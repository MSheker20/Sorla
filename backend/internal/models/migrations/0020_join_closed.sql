-- Açık girişte host yeni grup katılımını kapatabilir (PC §3.6). Var olan oyunlarda katılım açık kalır.
ALTER TABLE games ADD COLUMN join_closed boolean NOT NULL DEFAULT false;
