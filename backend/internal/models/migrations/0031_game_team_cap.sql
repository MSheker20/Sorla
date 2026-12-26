-- Oyunun grup sınırı açılışta hesabın yetkisinden yazılır; paket sonradan değişse de süren oyun etkilenmez.
ALTER TABLE games ADD COLUMN max_teams smallint NOT NULL DEFAULT 100
  CONSTRAINT chk_games_max_teams CHECK (max_teams BETWEEN 2 AND 100);
