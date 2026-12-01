package config

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestLoadDotEnvFile(t *testing.T) {
	dir := t.TempDir()
	p := filepath.Join(dir, ".env")
	body := "# yorum\nDOTENV_A=1   # satır içi\nDOTENV_B=\"a b # c\"\nexport DOTENV_C=x\nDOTENV_SET=dosya\n\nbozuk satır\n"
	require.NoError(t, os.WriteFile(p, []byte(body), 0o600))
	t.Setenv("DOTENV_SET", "ortam")
	for _, k := range []string{"DOTENV_A", "DOTENV_B", "DOTENV_C"} {
		require.NoError(t, os.Unsetenv(k))
		t.Cleanup(func() { _ = os.Unsetenv(k) })
	}

	require.NoError(t, LoadDotEnvFile(p))
	assert.Equal(t, "1", os.Getenv("DOTENV_A"))
	assert.Equal(t, "a b # c", os.Getenv("DOTENV_B"))
	assert.Equal(t, "x", os.Getenv("DOTENV_C"))
	assert.Equal(t, "ortam", os.Getenv("DOTENV_SET"), "gerçek ortam dosyadan üstün olmalı")
}

func TestLoadDotEnvFileMissingIsNoop(t *testing.T) {
	require.NoError(t, LoadDotEnvFile(filepath.Join(t.TempDir(), "yok.env")))
}
