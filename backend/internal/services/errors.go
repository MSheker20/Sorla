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
	ErrSessionOpen              = newErr("session_open")
	ErrStageNotPending          = newErr("stage_not_pending")
	ErrPreviousStageIncomplete  = newErr("previous_stage_incomplete")
	ErrNotEnoughTeams           = newErr("not_enough_teams")
	ErrCompetitionNotReady      = newErr("competition_not_ready")
	ErrAlreadyAnswered          = newErr("already_answered")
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
	ErrCompetitionLive      = newErr("competition_live")
	ErrConfirmationMismatch = newErr("confirmation_mismatch")
	ErrStageLimit           = newErr("stage_limit")
	ErrStageHasSessions     = newErr("stage_has_sessions")
	ErrOrderMismatch        = newErr("order_mismatch")
	ErrTeamLimit            = newErr("team_limit")
	ErrTeamHasHistory       = newErr("team_has_history")
	ErrTeamColorTaken       = newErr("team_color_taken")
	ErrTeamShapeTaken       = newErr("team_shape_taken")
	ErrStageTeamLimit       = newErr("stage_team_limit")
	ErrStageNotEditable     = newErr("stage_not_editable")
	ErrQuestionLimit        = newErr("question_limit")
	ErrOptionCount          = newErr("option_count")
	ErrExactlyOneCorrect    = newErr("exactly_one_correct_required")
	ErrAssetKindMismatch    = newErr("asset_kind_mismatch")

	// Dosya/içe aktarma hataları (PC §8.5, §8.6).
	ErrFileMissing          = newErr("file_missing")
	ErrFileTooLarge         = newErr("file_too_large")
	ErrUnsupportedMediaType = newErr("unsupported_media_type")
	ErrImportInvalid        = newErr("import_invalid")

	// Yaşam döngüsü hataları (PC §3.3, §8.3).
	ErrInvalidStatus          = newErr("invalid_status")
	ErrCompetitionHasSessions = newErr("competition_has_sessions")
	ErrNoOpenSession          = newErr("no_open_session")
	// ErrNotRevealed iç kapı hatasıdır: doğru cevap reveal öncesi play/display'e verilmez.
	// PC §8.1'de karşılığı yoktur; controller bunu istemciye 403 `forbidden` olarak çevirmelidir.
	ErrNotRevealed = newErr("not_revealed")
)

// AlreadyAnsweredError grubun mevcut cevabının option_id'sini taşır (PC §4.7 adım 5).
// Bu grubun kendi bilgisidir; doğruluk bilgisi içermez.
type AlreadyAnsweredError struct {
	OptionID uuid.UUID
}

func (e *AlreadyAnsweredError) Error() string { return ErrAlreadyAnswered.Code }

// Is errors.Is(err, ErrAlreadyAnswered) eşleşmesini sağlar.
func (e *AlreadyAnsweredError) Is(target error) bool { return target == ErrAlreadyAnswered }

// Code err'in kararlı kodunu döner; iş kuralı hatası değilse boş döner. PostgreSQL ölü kilit
// (40P01) ve serileştirme (40001) hataları — InTx yeniden denemeleri tükendiyse — burada, tek yerde
// `version_conflict` koduna eşlenir (409; istemci durumu yenileyip yeniden dener, 500 dönmez).
func Code(err error) string {
	var ae *AlreadyAnsweredError
	if errors.As(err, &ae) {
		return ErrAlreadyAnswered.Code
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
