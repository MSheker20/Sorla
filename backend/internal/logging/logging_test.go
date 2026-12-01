package logging

import (
	"bytes"
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestNew(t *testing.T) {
	var buf bytes.Buffer
	l, err := New(&buf, "json", "warn")
	require.NoError(t, err)
	l.Info("gizli")
	l.Warn("görünür", "k", "v")
	var rec map[string]any
	require.NoError(t, json.Unmarshal(buf.Bytes(), &rec))
	assert.Equal(t, "görünür", rec["msg"])
	assert.Equal(t, "v", rec["k"])

	buf.Reset()
	l, err = New(&buf, "text", "debug")
	require.NoError(t, err)
	l.Debug("merhaba")
	assert.Contains(t, buf.String(), "msg=merhaba")
}

func TestNewInvalid(t *testing.T) {
	_, err := New(&bytes.Buffer{}, "xml", "info")
	assert.Error(t, err)
	_, err = New(&bytes.Buffer{}, "json", "trace")
	assert.Error(t, err)
}
