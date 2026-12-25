package services

import (
	"sync"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Kilit sırası (PC §4.4): yarışma → etap → oturum. finalize eskiden oturum → etap → yarışma
// sırasıyla kilitliyordu; withdraw/SetStageTeams ve create_session yarışma → etap. Eşzamanlı
// çalıştıklarında ölü kilit (40P01) 500 olarak dönüyordu. Burada iki yol paralel koşturulur;
// hiçbir sonuç iç hata (kodsuz) olmamalı ve son durum tutarlı olmalıdır.

const lockRaceRounds = 15

// allowed hatanın beklenen bir iş kuralı kodu olup olmadığını döner (nil da kabul).
func allowedCode(err error, codes ...string) bool {
	if err == nil {
		return true
	}
	c := Code(err)
	for _, want := range codes {
		if c == want {
			return true
		}
	}
	return false
}

func TestLockOrderFinalizeVsWithdraw(t *testing.T) {
	for round := 0; round < lockRaceRounds; round++ {
		e := newEnv(t, envOpts{teams: 3, questions: 1})
		e.driveTo(models.StatusStageResults)
		studio := NewStudio(StudioOptions{Store: testStore, Clock: e.clock})
		req := e.request(ActionFinalize)

		var wg sync.WaitGroup
		var finErr, wdErr error
		start := make(chan struct{})
		wg.Add(2)
		go func() {
			defer wg.Done()
			<-start
			_, finErr = e.g.Act(e.ctx, req)
		}()
		go func() {
			defer wg.Done()
			<-start
			_, wdErr = studio.WithdrawTeam(e.ctx, e.game.ID, e.stages[0].ID, e.teams[2].ID, "yarış")
		}()
		close(start)
		wg.Wait()

		// Eşit grup kesinleştirmeden önce çekildiyse karar artık geçerli değildir.
		require.True(t, allowedCode(finErr, ErrVersionConflict.Code, ErrValidation.Code), "finalize: %v", finErr)
		require.True(t, allowedCode(wdErr, ErrStageFinalized.Code, ErrVersionConflict.Code), "withdraw: %v", wdErr)
		if finErr == nil {
			assert.Equal(t, models.StatusFinished, e.session().Status)
		}
	}
}

func TestLockOrderFinalizeVsCreateSession(t *testing.T) {
	for round := 0; round < lockRaceRounds; round++ {
		e := newEnv(t, envOpts{teams: 2, questions: 1})
		e.driveTo(models.StatusStageResults)
		req := e.request(ActionFinalize)

		var wg sync.WaitGroup
		var finErr, csErr error
		start := make(chan struct{})
		wg.Add(2)
		go func() {
			defer wg.Done()
			<-start
			_, finErr = e.g.Act(e.ctx, req)
		}()
		go func() {
			defer wg.Done()
			<-start
			_, _, csErr = e.g.CreateSession(e.ctx, CreateSessionRequest{GameID: e.game.ID, StageID: e.stages[0].ID,
				RequestID: uuid.New(), HostSessionID: &e.host})
		}()
		close(start)
		wg.Wait()

		require.True(t, allowedCode(finErr, ErrVersionConflict.Code), "finalize: %v", finErr)
		require.Error(t, csErr, "etap zaten oturumlu: yeni oturum açılamaz")
		require.True(t, allowedCode(csErr, ErrSessionOpen.Code, ErrStageNotPending.Code, ErrGameFinished.Code, ErrVersionConflict.Code),
			"create_session: %v", csErr)
	}
}

// Belirlenimci sürüm: başka bir transaction (withdraw/SetStageTeams/create_session gibi) yarışma
// satırını tutarken finalize başlar; sonra o transaction etabı kilitlemeye çalışır. Eski sırada
// finalize etabı tutup yarışmayı beklediği için ikinci kilit hiç gelmez (ölü kilit; burada
// lock_timeout ile 55P03). Yeni sırada finalize yarışma kilidinde bekler, etap serbesttir.
func TestLockOrderFinalizeWaitsBehindGameHolder(t *testing.T) {
	e := newEnv(t, envOpts{teams: 2, questions: 1})
	e.driveTo(models.StatusStageResults)
	req := e.request(ActionFinalize)

	held := make(chan struct{})
	release := make(chan struct{})
	holderErr := make(chan error, 1)
	go func() {
		once := sync.Once{}
		holderErr <- testStore.InTx(e.ctx, func(r *repository.Repo) error {
			if _, err := r.LockGame(e.game.ID); err != nil {
				return err
			}
			once.Do(func() { close(held) })
			<-release
			if err := r.SetLocalLockTimeout(500 * time.Millisecond); err != nil {
				return err
			}
			_, err := r.LockStage(e.stages[0].ID)
			return err
		})
	}()
	<-held
	finErr := make(chan error, 1)
	go func() {
		_, err := e.g.Act(e.ctx, req)
		finErr <- err
	}()
	time.Sleep(300 * time.Millisecond) // finalize kilitlerinden birinde beklemeye girsin
	close(release)
	require.NoError(t, <-holderErr, "yarışmayı tutan transaction etabı alabilmeli")
	require.NoError(t, <-finErr)
	assert.Equal(t, models.StatusFinished, e.session().Status)
}
