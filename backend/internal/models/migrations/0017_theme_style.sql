-- Tema stili (PC §3.4, DESIGN §4.1): renkten bağımsız görünüm katmanı. Eski temalar bugünkü görünümde ('stamp') kalır.
ALTER TABLE themes ADD COLUMN style varchar(16) NOT NULL DEFAULT 'stamp';
ALTER TABLE themes ADD CONSTRAINT chk_themes_style CHECK (style IN ('stamp', 'cyberpunk', 'arcade', 'studio', 'chalk', 'space', 'minimal'));
