package services

import (
	"encoding/json"
	"errors"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"syscall"
	"time"
)

// Gece yedeğinin durum dosyaları (ops/backup.sh yazar). Son başarı ayrı durur: başarısız gece onu silmez.
const (
	backupRunFile     = "backup-last-run.json"
	backupSuccessFile = "backup-last-success.json"
	backupMaxAge      = 26 * time.Hour
)

// Site sitenin durumunu okur: sürüm, boş disk ve gece yedeği (PC §8.2a).
type Site struct {
	Version, BuiltAt string
	// DiskPath boş yeri ölçülen yoldur (yükleme kökü).
	DiskPath string
	// StatusDir yedek durum dosyalarının klasörüdür; boşsa (geliştirme) kayıt yok sayılır.
	StatusDir string
}

// BackupRun bir gece yedeğinin sonucudur.
type BackupRun struct {
	FinishedAt time.Time `json:"finished_at"`
	Verified   bool      `json:"verified"`
	Offsite    bool      `json:"offsite"`
}

// DiskSpace bayt olarak boş ve toplam yerdir.
type DiskSpace struct {
	FreeBytes  uint64 `json:"free_bytes"`
	TotalBytes uint64 `json:"total_bytes"`
}

// SiteStatus panelin Durum bölümüdür. Okunamayan parça null'dır.
type SiteStatus struct {
	Version           string     `json:"version"`
	BuiltAt           string     `json:"built_at"`
	Disk              *DiskSpace `json:"disk"`
	LastBackup        *BackupRun `json:"last_backup"`
	LastBackupSuccess *time.Time `json:"last_backup_success_at"`
	// BackupStale son başarılı gece yedeği 26 saatten eski ya da hiç yok demektir.
	BackupStale bool `json:"backup_stale"`
}

// Status now anındaki durumu döner.
func (s Site) Status(now time.Time) SiteStatus {
	out := SiteStatus{Version: s.Version, BuiltAt: s.BuiltAt, LastBackup: s.backupFile(backupRunFile), BackupStale: true}
	if ok := s.backupFile(backupSuccessFile); ok != nil {
		out.LastBackupSuccess = &ok.FinishedAt
		out.BackupStale = now.Sub(ok.FinishedAt) > backupMaxAge
	}
	var st syscall.Statfs_t
	if err := syscall.Statfs(s.DiskPath, &st); err != nil {
		slog.Warn("disk space unavailable", "err", err)
	} else {
		block := uint64(st.Bsize)
		out.Disk = &DiskSpace{FreeBytes: st.Bavail * block, TotalBytes: st.Blocks * block}
	}
	return out
}

func (s Site) backupFile(name string) *BackupRun {
	if s.StatusDir == "" {
		return nil
	}
	raw, err := os.ReadFile(filepath.Join(s.StatusDir, name))
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	var run BackupRun
	if err == nil {
		err = json.Unmarshal(raw, &run)
	}
	if err != nil {
		slog.Warn("backup status unreadable", "file", name, "err", err)
		return nil
	}
	return &run
}
