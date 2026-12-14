-- D17 : suppression d'un compte de pawrise-auth (purge par DELETE /internal/owners/{userId}).
-- Un jeton d'accès reste valable jusqu'à son expiration (15 min) : tant que la ligne existe, l'API refuse
-- les jetons de ce compte, pour qu'il ne recrée pas de données orphelines après la purge.
-- Seul l'identifiant (`sub`, UUID aléatoire, sans lien avec une autre donnée) est gardé, 24 h au plus.
CREATE TABLE deleted_owner (
    id_user     uuid        PRIMARY KEY,                        -- compte de pawrise-auth (`sub`), sans FK
    deleted_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_deleted_owner_deleted_at ON deleted_owner (deleted_at);
