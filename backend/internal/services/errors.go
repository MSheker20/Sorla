package services

import (
	"errors"

	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

// Error PC §8.1'deki kararlı snake_case koduna eşlenen iş kuralı hatasıdır.
// Sentinel değerler errors.Is ile ayırt edilir; HTTP durum kodu controller katmanının işidir.
type Error struct {
	Code string
}

func (e *Error) Error() string { return e.Code }

func newErr(code string) *Error { return &Error{Code: code} }

// Kararlı hata kodları (PC §4, §6, §8).
var (
	ErrNotFound                 = newErr("not_found")
	ErrThemeReadOnly            = newErr("theme_read_only")
	ErrThemeStyleInvalid        = newErr("theme_style_invalid")
	ErrThemeLocked              = newErr("theme_locked")
	ErrAccountDisabled          = newErr("account_disabled")
	ErrForbidden                = newErr("forbidden")
	ErrValidation               = newErr("validation_failed")
	ErrUnknownAction            = newErr("unknown_action")
	ErrInvalidRequestID         = newErr("invalid_request_id")
	ErrInvalidTransition        = newErr("invalid_transition")
	ErrVersionConflict          = newErr("version_conflict")
	ErrTooLateToPause           = newErr("too_late_to_pause")
	ErrTimeExtensionLimit       = newErr("time_extension_limit")
	ErrNoQuestionsLeft          = newErr("no_questions_left")
	ErrQuestionAlreadyPlayed    = newErr("question_already_played")
	ErrNotAllowedDuringAnswer   = newErr("not_allowed_during_answering")
	ErrUnsupportedLocale        = newErr("unsupported_locale")
	ErrNoScoredQuestions        = newErr("no_scored_questions")
	ErrTieUnresolved            = newErr("tie_unresolved")
	ErrNoTie                    = newErr("no_tie")
	ErrNoTiebreakQuestions      = newErr("no_tiebreak_questions")
	ErrNotInTiebreak            = newErr("not_in_tiebreak")
	ErrTiebreakStarted          = newErr("tiebreak_started")
	ErrSessionOpen              = newErr("session_open")
	ErrStageNotPending          = newErr("stage_not_pending")
	ErrPreviousStageIncomplete  = newErr("previous_stage_incomplete")
	ErrNotEnoughTeams           = newErr("not_enough_teams")
	ErrAlreadyAnswered          = newErr("already_answered")
	ErrAlreadyVoted             = newErr("already_voted")
	ErrMatchNotCurrent          = newErr("match_not_current")
	ErrEntryNotInMatch          = newErr("entry_not_in_match")
	ErrMatchTied                = newErr("match_tied")
	ErrMatchNotTied             = newErr("match_not_tied")
	ErrRevoteUsed               = newErr("revote_used")
	ErrNoMatchesLeft            = newErr("no_matches_left")
	ErrAnswerWindowClosed       = newErr("answer_window_closed")
	ErrGamePaused               = newErr("game_paused")
	ErrQuestionNotCurrent       = newErr("question_not_current")
	ErrAnswerModeForbidsPlayers = newErr("answer_mode_forbids_players")
	ErrAnswerModeForbidsHost    = newErr("answer_mode_forbids_host")
	ErrTeamNotInStage           = newErr("team_not_in_stage")
	ErrOptionNotInQuestion      = newErr("option_not_in_question")
	ErrRequestIDReused          = newErr("request_id_reused")
	ErrAlreadyRevealed          = newErr("already_revealed")
	ErrStageFinalized           = newErr("stage_finalized")
	ErrAlreadyReversed          = newErr("already_reversed")
	ErrCannotReverseReversal    = newErr("cannot_reverse_reversal")

	// Stüdyo içerik hataları (PC §8.3–§8.5).
	ErrMissingDefaultLocale = newErr("missing_default_locale")
	ErrConfirmationMismatch = newErr("confirmation_mismatch")
	ErrStageLimit           = newErr("stage_limit")
	ErrOrderMismatch        = newErr("order_mismatch")
	ErrTeamLimit            = newErr("team_limit")
	ErrTeamIdentityTaken    = newErr("team_identity_taken")
	ErrStageTeamLimit       = newErr("stage_team_limit")
	ErrStageNotEditable     = newErr("stage_not_editable")
	ErrQuestionLimit        = newErr("question_limit")
	ErrOptionCount          = newErr("option_count")
	ErrEntryCount           = newErr("invalid_entry_count")
	ErrNoCorrect            = newErr("correct_option_required")
	ErrAssetKindMismatch    = newErr("asset_kind_mismatch")
	ErrInvalidVideoURL      = newErr("invalid_video_url")
	ErrVideoWithImage       = newErr("video_with_image")
	ErrNoVideo              = newErr("no_video")
	ErrNoAudio              = newErr("no_audio")
	ErrNoMedia              = newErr("no_media")
	ErrSlideEmpty           = newErr("slide_empty")
	ErrSlideLimit           = newErr("slide_limit")
	ErrNoSlidesLeft         = newErr("no_slides_left")

	// Dosya/içe aktarma hataları (PC §8.5, §8.6).
	ErrFileMissing          = newErr("file_missing")
	ErrFileTooLarge         = newErr("file_too_large")
	ErrUnsupportedMediaType = newErr("unsupported_media_type")
	ErrImportInvalid        = newErr("import_invalid")
	ErrBackupInvalid        = newErr("backup_invalid")
	ErrBackupVersion        = newErr("backup_version")
	ErrBackupTooLarge       = newErr("backup_too_large")

	// Yaşam döngüsü hataları (PC §3.3, §8.3).
	ErrInvalidStatus = newErr("invalid_status")
	ErrNoOpenSession = newErr("no_open_session")

	// Quiz/oyun ve giriş hataları (PC §3.3, §8.3, §8.8, §8.10).
	ErrQuizInCompetition = newErr("quiz_in_competition")
	ErrGameOpen          = newErr("game_open")
	ErrGameFinished      = newErr("game_finished")
	// ErrOpenGameLimit ve ErrPlanTeamLimit hesabın yetkisinden gelen sınırlardır (capabilities.go).
	ErrOpenGameLimit       = newErr("open_game_limit")
	ErrPlanTeamLimit       = newErr("plan_team_limit")
	ErrCompetitionNotReady = newErr("competition_not_ready")
	ErrQuizNotReady        = newErr("quiz_not_ready")
	ErrStagesNotAllowed    = newErr("stages_not_allowed")
	ErrAdvanceWithoutNext  = newErr("advance_without_next_stage")
	ErrTeamAlreadyInGame   = newErr("team_already_in_game")
	ErrInvalidTicket       = newErr("invalid_ticket")
	ErrInvalidPIN          = newErr("invalid_pin")
	ErrTeamNameTaken       = newErr("team_name_taken")
	ErrGameFull            = newErr("game_full")
	ErrGameNotJoinable     = newErr("game_not_joinable")
	ErrJoinClosed          = newErr("join_closed")
	ErrNoOpenGame          = newErr("no_open_game")
	ErrTeamNotInGame       = newErr("team_not_in_game")
	// ErrNotRevealed iç kapı hatasıdır: doğru cevap reveal öncesi play/display'e verilmez.
	// PC §8.1'de karşılığı yoktur; controller bunu istemciye 403 `forbidden` olarak çevirmelidir.
	ErrNotRevealed = newErr("not_revealed")
)

// AlreadyAnsweredError grubun mevcut cevabının option_id'sini taşır (PC §4.7 adım 5).
// Bu grubun kendi bilgisidir; doğruluk bilgisi içermez.
type AlreadyAnsweredError struct {
	OptionID *uuid.UUID
	Value    *float64
}

func (e *AlreadyAnsweredError) Error() string { return ErrAlreadyAnswered.Code }

// Is errors.Is(err, ErrAlreadyAnswered) eşleşmesini sağlar.
func (e *AlreadyAnsweredError) Is(target error) bool { return target == ErrAlreadyAnswered }

// AlreadyVotedError grubun bu eşleşmedeki kendi oyunu taşır.
type AlreadyVotedError struct {
	EntryID uuid.UUID
}

func (e *AlreadyVotedError) Error() string { return ErrAlreadyVoted.Code }

// Unwrap errors.Is(err, ErrAlreadyVoted) ve Code eşlemesini sağlar.
func (e *AlreadyVotedError) Unwrap() error { return ErrAlreadyVoted }

// GameOpenError quiz'in zaten açık bir oyunu olduğunu ve o oyunun kimliğini taşır (409 game_open, E49).
type GameOpenError struct {
	GameID uuid.UUID
}

func (e *GameOpenError) Error() string { return ErrGameOpen.Code }

// Is errors.Is(err, ErrGameOpen) eşleşmesini sağlar.
func (e *GameOpenError) Is(target error) bool { return target == ErrGameOpen }

// Code err'in kararlı kodunu döner; iş kuralı hatası değilse boş döner. PostgreSQL ölü kilit
// (40P01) ve serileştirme (40001) hataları — InTx yeniden denemeleri tükendiyse — burada, tek yerde
// `version_conflict` koduna eşlenir (409; istemci durumu yenileyip yeniden dener, 500 dönmez).
func Code(err error) string {
	var ae *AlreadyAnsweredError
	if errors.As(err, &ae) {
		return ErrAlreadyAnswered.Code
	}
	var ge *GameOpenError
	if errors.As(err, &ge) {
		return ErrGameOpen.Code
	}
	var e *Error
	if errors.As(err, &e) {
		return e.Code
	}
	if repository.IsTxConflict(err) {
		return ErrVersionConflict.Code
	}
	return ""
}
