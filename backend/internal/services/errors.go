package services

import (
	"errors"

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

// Code err'in kararlı kodunu döner; iş kuralı hatası değilse boş döner.
func Code(err error) string {
	var ae *AlreadyAnsweredError
	if errors.As(err, &ae) {
		return ErrAlreadyAnswered.Code
	}
	var e *Error
	if errors.As(err, &e) {
		return e.Code
	}
	return ""
}
