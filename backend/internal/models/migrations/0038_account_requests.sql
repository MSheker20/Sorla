-- Giriş ekranından gelen hesap istekleri. Onaylanınca ya da reddedilince satır silinir.
CREATE TABLE account_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(80) NOT NULL,
  email varchar(254) NOT NULL,
  place varchar(16) NOT NULL
    CONSTRAINT chk_account_requests_place CHECK (place IN ('school','club','organization','personal')),
  note varchar(500) NOT NULL,
  locale varchar(5) NOT NULL
    CONSTRAINT chk_account_requests_locale CHECK (locale IN ('tr','en')),
  created_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX account_requests_email_key ON account_requests (email);
