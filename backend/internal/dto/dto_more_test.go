package dto

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// DTO dönüştürücülerinin birim testleri: host görünümü (doğru cevap her zaman, ses yok), tema
// ses ayrımı (S25), display alan kapıları (PC §5.1) ve yardımcılar.

type fixture struct {
	team1, team2, correct, wrong, logo, sound, img, qAudio, oAudio, teamLogo uuid.UUID
	dir                                                                      *services.Directory
	media                                                                    map[uuid.UUID]string
}

func newFixture() fixture {
	f := fixture{team1: uuid.New(), team2: uuid.New(), correct: uuid.New(), wrong: uuid.New(), logo: uuid.New(), sound: uuid.New(),
		img: uuid.New(), qAudio: uuid.New(), oAudio: uuid.New(), teamLogo: uuid.New()}
	f.dir = &services.Directory{DefaultLocale: "tr", ContentLocales: []string{"tr", "en"},
		Teams: []services.TeamInfo{
			{ID: f.team1, Number: 1, Name: models.LocalizedText{"tr": "Bir", "en": "One"}, Color: "team-1", Shape: "circle", Fill: "solid", LogoAssetID: &f.teamLogo, ConnectedDevices: 2, Status: models.StageTeamActive},
			{ID: f.team2, Number: 2, Name: models.LocalizedText{"tr": "İki"}, Color: "team-2", Shape: "square", Fill: "ring", Status: models.StageTeamActive},
		},
		Theme: &services.ThemeInfo{Colors: models.JSON(`{"bg":"#000"}`), FontFamily: "system",
			Assets: map[string]uuid.UUID{"logo": f.logo, "sound_reveal": f.sound, "background_image": uuid.New()}}}
	f.media = map[uuid.UUID]string{f.logo: "/uploads/lo/logo", f.sound: "/uploads/so/sound", f.img: "/uploads/im/img",
		f.qAudio: "/uploads/qa/qaudio", f.oAudio: "/uploads/oa/oaudio", f.teamLogo: "/uploads/tl/teamlogo"}
	return f
}

func TestBuildThemeSoundSplit(t *testing.T) {
	f := newFixture()
	play := buildTheme(f.dir, f.media, false)
	require.NotNil(t, play)
	assert.Equal(t, map[string]string{"logo": "/uploads/lo/logo"}, play.Assets, "play/host ses almaz; URL'si olmayan varlık atlanır")
	disp := buildTheme(f.dir, f.media, true)
	assert.Equal(t, "/uploads/so/sound", disp.Assets["sound_reveal"])
	assert.JSONEq(t, `{"bg":"#000"}`, string(disp.Colors))
	assert.Nil(t, buildTheme(nil, nil, true))
	assert.Nil(t, buildTheme(&services.Directory{}, nil, true))
	noColors := buildTheme(&services.Directory{Theme: &services.ThemeInfo{}}, nil, false)
	assert.Equal(t, "null", string(noColors.Colors))

	assert.Equal(t, "A", optionLabel(0))
	assert.Equal(t, "Z", optionLabel(25))
	assert.Equal(t, "", optionLabel(26))
	assert.Equal(t, "", optionLabel(-1))
	assert.Equal(t, "", mediaURL(f.media, nil))
	assert.Equal(t, Text{Text: "One", Locale: "en"}, ResolveText(models.LocalizedText{"tr": "Bir", "en": "One"}, "en", "tr"))
	assert.Equal(t, Text{Text: "Bir", Locale: "tr"}, ResolveText(models.LocalizedText{"tr": "Bir"}, "en", "tr"))
}

func TestHostStateAlwaysCarriesAnswerButNoAudio(t *testing.T) {
	f := newFixture()
	empty := NewHostState(HostInput{Now: time.Unix(0, 0), Dir: f.dir, Media: f.media})
	assert.Nil(t, empty.Session)
	assert.Empty(t, empty.Teams)

	now := time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)
	deadline := now.Add(10 * time.Second)
	rem := 10000
	actor := models.ActorSystem
	rms := 1234
	sqID, qID, nextID := uuid.New(), uuid.New(), uuid.New()
	v := &services.HostView{ServerNow: now,
		Session: models.GameSession{ID: uuid.New(), StageID: uuid.New(), Status: models.StatusStageResults, Version: 4, Rev: 9,
			ContentLocale: "tr", PlayersEnabled: true, DeadlineAt: &deadline},
		RemainingMS:    &rem,
		LastTransition: &models.SessionTransition{Action: "system_deadline", ActorType: &actor, CreatedAt: now},
		Question: &services.HostQuestion{SQID: sqID, GameQuestionID: qID, Ordinal: 2, Status: models.SQRevealed, AnswerMode: models.ModeBoth,
			Points: 10, TimeLimitSec: 20, Text: models.LocalizedText{"tr": "Soru"}, Explanation: models.LocalizedText{"tr": "Açıklama"},
			ImageAssetID: &f.img, CorrectOptionID: &f.correct, ExtensionSecondsUsed: 15,
			Options: []services.HostOption{{ID: f.correct, Position: 0, Text: models.LocalizedText{"tr": "Doğru"}, IsCorrect: true},
				{ID: f.wrong, Position: 1, Text: models.LocalizedText{"tr": "Yanlış"}}}},
		NextQuestion: &services.HostNextQuestion{GameQuestionID: nextID, Type: "multiple_choice", Text: models.LocalizedText{"tr": "Sonraki"}, CorrectOptionID: &f.wrong,
			Options: []services.HostOption{{ID: f.wrong, Position: 1, Text: models.LocalizedText{"tr": "Şık"}}}},
		Teams: []services.HostTeamRow{{TeamID: f.team1, Total: 20, QuestionDelta: 10, Rank: 1,
			Answer: &models.Answer{OptionID: &f.correct, Source: models.SourcePlayer, AcceptedAt: now, ResponseMS: &rms}}},
		OptionCounts: map[uuid.UUID]int{f.correct: 1},
		Results: &services.StageResults{Ranking: []services.RankRow{{TeamID: f.team1, Total: 20, Correct: 2, Rank: 1}, {TeamID: f.team2, Rank: 2}},
			Tie: &services.Tie{Rank: 2, TeamIDs: []uuid.UUID{f.team2}, Slots: 1}},
	}
	st := NewHostState(HostInput{Now: time.Unix(0, 0), View: v, Dir: f.dir, Media: f.media, Total: 3, HostConnected: true})
	assert.Equal(t, now, st.ServerNow, "görünümün sunucu zamanı kullanılır")
	require.NotNil(t, st.Session.LastTransition)
	assert.Equal(t, "system", st.Session.LastTransition.ActorType)
	assert.Equal(t, &f.correct, st.Question.CorrectOptionID)
	assert.True(t, st.Question.Options[0].IsCorrect)
	assert.Equal(t, "B", st.Question.Options[1].Label)
	assert.Equal(t, "/uploads/im/img", st.Question.ImageURL)
	assert.EqualValues(t, 3, st.Question.Total)
	assert.Equal(t, &f.wrong, st.NextQuestion.CorrectOptionID)
	assert.Equal(t, []HostOption{{ID: f.wrong, Label: "B", Text: models.LocalizedText{"tr": "Şık"}}}, st.NextQuestion.Options)
	require.Len(t, st.Teams, 2)
	assert.Equal(t, "/uploads/tl/teamlogo", st.Teams[0].LogoURL)
	assert.Equal(t, 2, st.Teams[0].ConnectedDevices)
	require.NotNil(t, st.Teams[0].Answer)
	assert.Equal(t, &rms, st.Teams[0].Answer.ResponseMS)
	assert.Nil(t, st.Teams[1].Answer)
	assert.Equal(t, 1, st.OptionCounts[f.correct.String()])
	require.NotNil(t, st.Results)
	assert.Equal(t, 2, st.Results.Ranking[0].CorrectCount)
	require.NotNil(t, st.Results.Tie)
	assert.Equal(t, 1, st.Results.Tie.Slots)

	raw, err := json.Marshal(st)
	require.NoError(t, err)
	body := string(raw)
	assert.NotContains(t, body, "audio", "host ses URL'si almaz (S25)")
	assert.NotContains(t, body, "/uploads/so/sound")
	assert.NotContains(t, body, "join_code", "katılım kodu yalnızca admin")
	// Son geçiş aktörsüz olabilir.
	v.LastTransition.ActorType = nil
	v.Results.Tie = nil
	st = NewHostState(HostInput{View: v, Dir: f.dir, Media: f.media})
	assert.Equal(t, "", st.Session.LastTransition.ActorType)
	assert.Nil(t, st.Results.Tie)
}

func TestScoreEventAndAnswerDTOs(t *testing.T) {
	sq, rev := uuid.New(), uuid.New()
	reason := "düzeltme"
	e := models.ScoreEvent{ID: uuid.New(), Seq: 7, TeamID: uuid.New(), SQID: &sq, Kind: models.ScoreKindReversal, Delta: -10,
		ReversesEventID: &rev, Reason: &reason, ActorType: models.ActorHost, IdempotencyKey: "gizli-anahtar"}
	d := NewScoreEvent(e)
	assert.Equal(t, int64(7), d.Seq)
	assert.Equal(t, &rev, d.ReversesEventID)
	raw, err := json.Marshal(d)
	require.NoError(t, err)
	assert.NotContains(t, string(raw), "gizli-anahtar", "idempotency anahtarı istemciye gitmez")

	dev := uuid.New()
	a := models.Answer{ID: uuid.New(), SQID: sq, TeamID: uuid.New(), OptionID: new(uuid.New()), Source: models.SourceHost,
		PlayerDeviceID: &dev, RequestID: uuid.New()}
	ha := NewHostAnswer(a)
	assert.Equal(t, a.OptionID, ha.OptionID)
	raw, err = json.Marshal(ha)
	require.NoError(t, err)
	assert.NotContains(t, string(raw), dev.String(), "cihaz kimliği dönmez")
	assert.NotContains(t, string(raw), a.RequestID.String())
}

func publicView(f fixture, status string) *services.PublicView {
	return &services.PublicView{ServerNow: time.Now(), Status: status, ContentLocale: "en", Ordinal: 1, TotalQuestions: 3,
		Standings:       []services.Standing{{TeamID: f.team1, Total: 10, Rank: 1}, {TeamID: f.team2, Rank: 2}, {TeamID: uuid.New(), Rank: 3}},
		AnsweredTeamIDs: []uuid.UUID{f.team1},
		TeamChoices:     map[uuid.UUID]uuid.UUID{f.team1: f.correct},
		OptionCounts:    map[uuid.UUID]int{f.correct: 1},
		QuestionDeltas:  map[uuid.UUID]int{f.team1: 10},
		OwnAnswer:       &services.OwnAnswer{OptionID: &f.correct, Correct: ptr(true)},
		Question: &services.PublicQuestion{SQID: uuid.New(), Text: services.ResolvedText{Text: "Q", Locale: "en"},
			Passage: &services.ResolvedText{Text: "P", Locale: "en"}, ImageAssetID: &f.img, AudioAssetID: &f.qAudio,
			Options: []services.PublicOption{{ID: f.correct, Position: 0, AudioAssetID: &f.oAudio}, {ID: f.wrong, Position: 1}},
			Reveal:  &services.PublicReveal{CorrectOptionID: &f.correct, Explanation: &services.ResolvedText{Text: "E", Locale: "en"}}},
	}
}

func TestDisplayStateGates(t *testing.T) {
	f := newFixture()
	none := NewDisplayState(DisplayInput{Now: time.Unix(1, 0), Dir: f.dir, Media: f.media})
	assert.Nil(t, none.Session)
	assert.Equal(t, "/uploads/so/sound", none.Theme.Assets["sound_reveal"], "display tema seslerini alır")

	lobby := publicView(f, models.StatusLobby)
	lobby.Question = nil
	st := NewDisplayState(DisplayInput{View: lobby, Dir: f.dir, Media: f.media, HostConnected: true})
	require.Len(t, st.Teams, 2, "rehberde olmayan grup atlanır")
	require.NotNil(t, st.Teams[0].Connected)
	assert.True(t, *st.Teams[0].Connected)
	assert.False(t, *st.Teams[1].Connected)
	assert.Nil(t, st.Teams[0].Answered)
	assert.Nil(t, st.Teams[0].OptionID)
	assert.Equal(t, "One", st.Teams[0].Name.Text)

	ans := NewDisplayState(DisplayInput{View: publicView(f, models.StatusAnswering), Dir: f.dir, Media: f.media})
	require.NotNil(t, ans.Teams[0].Answered)
	assert.True(t, *ans.Teams[0].Answered)
	assert.False(t, *ans.Teams[1].Answered)
	assert.Nil(t, ans.Teams[0].OptionID, "revealed öncesi seçilen şık yok")
	assert.Zero(t, ans.Teams[0].AnswerOrder, "revealed öncesi cevap sırası yok")
	assert.Nil(t, ans.OptionCounts)
	assert.Nil(t, ans.Question.CorrectOptionID)
	assert.Nil(t, ans.Question.Explanation)
	assert.Equal(t, "/uploads/qa/qaudio", ans.Question.AudioURL)
	assert.Equal(t, "/uploads/oa/oaudio", ans.Question.Options[0].AudioURL)
	assert.Equal(t, "", ans.Question.Options[1].AudioURL)

	rv := publicView(f, models.StatusRevealed)
	rv.AnsweredTeamIDs = []uuid.UUID{f.team2, f.team1}
	rev := NewDisplayState(DisplayInput{View: rv, Dir: f.dir, Media: f.media})
	assert.Equal(t, 2, rev.Teams[0].AnswerOrder)
	assert.Equal(t, 1, rev.Teams[1].AnswerOrder, "ilk cevap veren")
	assert.Equal(t, &f.correct, rev.Question.CorrectOptionID)
	assert.Equal(t, "E", rev.Question.Explanation.Text)
	assert.Equal(t, &f.correct, rev.Teams[0].OptionID)
	assert.Equal(t, 1, rev.OptionCounts[f.correct.String()])
	assert.Equal(t, 10, *rev.Teams[0].QuestionDelta)

	board := publicView(f, models.StatusScoreboard)
	board.Question = nil
	sb := NewDisplayState(DisplayInput{View: board, Dir: f.dir, Media: f.media})
	assert.Nil(t, sb.Teams[0].Answered)
	assert.Nil(t, sb.Teams[0].OptionID)
	assert.Equal(t, 10, *sb.Teams[0].QuestionDelta, "son sorunun puanı")
	raw, err := json.Marshal(sb)
	require.NoError(t, err)
	assert.False(t, strings.Contains(string(raw), "correct"), string(raw))
}

// Bütün gruplar yalnız telefonda sıralama görünürken gider; yarışmacı ekranı kapalıyken soru sırasında da görünür.
func TestPlayScoreboardRows(t *testing.T) {
	f := newFixture()
	for _, c := range []struct {
		status string
		off    bool
		rows   int
	}{
		{models.StatusLobby, false, 1}, {models.StatusLobby, true, 1}, {models.StatusSlideShown, false, 1},
		{models.StatusQuestionShown, false, 1}, {models.StatusAnswering, false, 1}, {models.StatusPaused, false, 1},
		{models.StatusLocked, false, 1}, {models.StatusRevealed, false, 1},
		{models.StatusAnswering, true, 2}, {models.StatusRevealed, true, 2},
		{models.StatusScoreboard, false, 2}, {models.StatusStageResults, false, 2}, {models.StatusFinished, false, 2},
	} {
		v := publicView(f, c.status)
		v.PlayersDisabled = c.off
		ps := NewPlayState(PlayInput{View: v, Dir: f.dir, Self: f.dir.Teams[1], Media: f.media, TeamID: f.team2})
		require.Len(t, ps.Scoreboard, c.rows, "%s kapalı=%v", c.status, c.off)
		assert.Equal(t, f.team2, ps.Scoreboard[c.rows-1].TeamID, c.status)
	}
}

func TestPlayStateGatesAndLocale(t *testing.T) {
	f := newFixture()
	self := f.dir.Teams[0]
	none := NewPlayState(PlayInput{Now: time.Unix(1, 0), Dir: f.dir, Self: self, Media: f.media, TeamID: f.team1})
	assert.Nil(t, none.Session)
	assert.Equal(t, "Bir", none.Team.Name.Text, "oturum yokken varsayılan dil")
	assert.Equal(t, map[string]string{"logo": "/uploads/lo/logo"}, none.Theme.Assets)

	ans := NewPlayState(PlayInput{View: publicView(f, models.StatusAnswering), Dir: f.dir, Self: self, Media: f.media, TeamID: f.team1, CanAnswer: true})
	assert.Equal(t, "One", ans.Team.Name.Text)
	assert.True(t, ans.Question.CanAnswer)
	assert.Nil(t, ans.MyAnswer.Correct)
	assert.Nil(t, ans.MyDelta)
	require.Len(t, ans.Scoreboard, 1, "soru sırasında yalnız kendi satırı")
	assert.Equal(t, f.team1, ans.Scoreboard[0].TeamID)
	raw, err := json.Marshal(ans)
	require.NoError(t, err)
	assert.NotContains(t, string(raw), "audio")
	assert.NotContains(t, string(raw), "/uploads/qa/qaudio")

	rev := NewPlayState(PlayInput{View: publicView(f, models.StatusRevealed), Dir: f.dir, Self: self, Media: f.media, TeamID: f.team1})
	assert.Equal(t, 10, *rev.MyDelta)
	assert.True(t, *rev.MyAnswer.Correct)
	other := NewPlayState(PlayInput{View: publicView(f, models.StatusRevealed), Dir: f.dir, Self: f.dir.Teams[1], Media: f.media, TeamID: f.team2})
	assert.Nil(t, other.MyDelta, "başka grubun puanı görünmez")

	off := publicView(f, models.StatusAnswering)
	off.PlayersDisabled = true
	off.Question = nil
	ps := NewPlayState(PlayInput{View: off, Dir: f.dir, Self: self, Media: f.media, TeamID: f.team1})
	assert.True(t, ps.Session.PlayersDisabled)
	assert.Nil(t, ps.Question)
}
