-- Premier jet (maquette branchée sur l'API) : rappels, zones, alertes, notifications, partage, chat.
-- Tables et colonnes reprises de pawrise-doc/bdd/sql/pawrise_app_db.sql (MPD issu de bdd/diagrams/mpd.drawio).
-- Hors lot : escalation (chat sans escalade, D11), document, slot et tables du Portail Vet.
--
-- Écart avec le MPD (même règle que E1 du premier lot) :
--   E1 invitation.id_user, notification.id_user, conversation.id_user sans clé étrangère : les comptes
--      (user_account, owner) vivent dans pawrise-auth. Pas de cascade à la suppression du compte :
--      la purge (DELETE /internal/owners/{userId}) devra effacer ces lignes.

-- ---------------------------------------------------------------------
-- Partage (RG14)
-- ---------------------------------------------------------------------

CREATE TABLE invitation (
    id_invitation      uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    invited_email      varchar(255) NOT NULL,
    invitation_status  varchar(10)  NOT NULL DEFAULT 'pending',
    invited_at         timestamptz  NOT NULL DEFAULT now(),
    responded_at       timestamptz,
    id_pet             uuid         NOT NULL REFERENCES pet (id_pet) ON DELETE CASCADE,
    id_user            uuid         NOT NULL,                   -- E1 : émetteur, compte de pawrise-auth, sans FK
    CONSTRAINT ck_invitation_status CHECK (invitation_status IN ('pending', 'accepted', 'declined', 'cancelled')),
    CONSTRAINT ck_invitation_dates  CHECK (responded_at IS NULL OR responded_at >= invited_at)
);
-- Une seule invitation en attente par animal et par e-mail
CREATE UNIQUE INDEX uq_invitation_pending ON invitation (id_pet, lower(invited_email)) WHERE invitation_status = 'pending';

-- ---------------------------------------------------------------------
-- Rappels (RG28)
-- ---------------------------------------------------------------------

CREATE TABLE reminder (
    id_reminder    uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    reminder_type  varchar(20)  NOT NULL,
    label          varchar(100) NOT NULL,
    due_at         timestamptz  NOT NULL,
    done_at        timestamptz,                             -- RG28 : NULL = à faire
    id_pet         uuid         NOT NULL REFERENCES pet (id_pet) ON DELETE CASCADE,
    CONSTRAINT ck_reminder_type CHECK (reminder_type IN ('vaccine', 'treatment', 'other'))  -- RG28
);

-- ---------------------------------------------------------------------
-- Géozones et alertes
-- ---------------------------------------------------------------------

CREATE TABLE geo_zone_security (
    id_geo_zone       uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    geo_zone_name     varchar(100) NOT NULL,
    zone_type         varchar(10)  NOT NULL,
    center_latitude   numeric(9,6) NOT NULL,
    center_longitude  numeric(9,6) NOT NULL,
    radius            integer      NOT NULL,                -- mètres (RG31)
    emoji             varchar(8)   NOT NULL DEFAULT '📍',
    alerts_enabled    boolean      NOT NULL DEFAULT true,   -- RG34
    id_pet            uuid         NOT NULL REFERENCES pet (id_pet) ON DELETE CASCADE,  -- RG33, RG36
    CONSTRAINT ck_geo_zone_type      CHECK (zone_type IN ('safe', 'forbidden')),  -- RG32
    CONSTRAINT ck_geo_zone_radius    CHECK (radius > 0),
    CONSTRAINT ck_geo_zone_latitude  CHECK (center_latitude  BETWEEN -90  AND 90),
    CONSTRAINT ck_geo_zone_longitude CHECK (center_longitude BETWEEN -180 AND 180)
);

CREATE TABLE alert (
    id_alert         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    alert_type       varchar(30) NOT NULL,
    severity         varchar(10) NOT NULL,
    explanation      text        NOT NULL,                  -- RG51
    triggered_at     timestamptz NOT NULL DEFAULT now(),
    acknowledged_at  timestamptz,                           -- RG52 : partagé entre propriétaires
    data_scope       varchar(10),                           -- RG46 : périmètre (filtre véto), dérivé du type
    id_pet           uuid        NOT NULL REFERENCES pet (id_pet) ON DELETE CASCADE,  -- RG49
    id_geo_zone      uuid        REFERENCES geo_zone_security (id_geo_zone) ON DELETE SET NULL,
    CONSTRAINT ck_alert_type     CHECK (alert_type IN ('health', 'zone_exit', 'zone_entry', 'low_battery', 'collar_disconnected')),  -- RG46
    CONSTRAINT ck_alert_severity CHECK (severity IN ('info', 'warning', 'emergency')),   -- RG47
    CONSTRAINT ck_alert_scope    CHECK (data_scope IN ('activity', 'sleep', 'vitals', 'location')),
    -- RG48 : seules les alertes de zone sont reliées à une zone
    -- (id_geo_zone peut devenir NULL si la zone est supprimée, l'alerte est conservée)
    CONSTRAINT ck_alert_zone     CHECK (id_geo_zone IS NULL OR alert_type IN ('zone_exit', 'zone_entry'))
);

-- ---------------------------------------------------------------------
-- Notifications (RG83)
-- ---------------------------------------------------------------------

CREATE TABLE notification (
    id_notification    uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    notification_type  varchar(20)  NOT NULL,
    title              varchar(200) NOT NULL,
    created_at         timestamptz  NOT NULL DEFAULT now(),
    read_at            timestamptz,                         -- RG83 : lu par ce destinataire seulement
    id_user            uuid         NOT NULL,               -- E1 : destinataire, compte de pawrise-auth, sans FK
    id_pet             uuid         REFERENCES pet (id_pet) ON DELETE CASCADE,  -- vide pour une notification d'équipe
    id_alert           uuid         REFERENCES alert (id_alert) ON DELETE CASCADE,
    id_reminder        uuid         REFERENCES reminder (id_reminder) ON DELETE CASCADE,
    CONSTRAINT ck_notification_type CHECK (notification_type IN ('health', 'map', 'reminder', 'vet', 'access', 'appointment', 'teleconsultation', 'team'))  -- RG83
);

-- ---------------------------------------------------------------------
-- Chat IA (RG53, RG58, RG59)
-- ---------------------------------------------------------------------

CREATE TABLE conversation (
    id_conversation  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    started_at       timestamptz NOT NULL DEFAULT now(),
    id_pet           uuid        NOT NULL REFERENCES pet (id_pet) ON DELETE CASCADE,   -- RG58
    id_user          uuid        NOT NULL                                              -- E1, RG53 : sans FK
);

CREATE TABLE message (
    id_message        uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    sender_role       varchar(10) NOT NULL,
    content           text        NOT NULL,
    sent_at           timestamptz NOT NULL DEFAULT now(),
    model_version     varchar(50),
    sources           jsonb,
    confidence_score  numeric(4,3),
    quick_replies     jsonb,                                -- RG59 : suggestions de réponse de l'IA
    id_conversation   uuid        NOT NULL REFERENCES conversation (id_conversation) ON DELETE CASCADE,
    CONSTRAINT ck_message_sender_role CHECK (sender_role IN ('owner', 'ai', 'vet')),
    -- RG59 : champs IA renseignés pour les messages de l'IA uniquement
    CONSTRAINT ck_message_ai_fields   CHECK (sender_role = 'ai' OR (model_version IS NULL AND sources IS NULL AND confidence_score IS NULL AND quick_replies IS NULL)),
    CONSTRAINT ck_message_confidence  CHECK (confidence_score BETWEEN 0 AND 1)
);

-- ---------------------------------------------------------------------
-- Index de performance
-- ---------------------------------------------------------------------

CREATE INDEX ix_invitation_user              ON invitation (id_user);
CREATE INDEX ix_reminder_pet_due             ON reminder (id_pet, due_at);
CREATE INDEX ix_reminder_pending_due         ON reminder (due_at) WHERE done_at IS NULL;  -- échéances proches (US-16)
CREATE INDEX ix_geo_zone_pet                 ON geo_zone_security (id_pet);
CREATE INDEX ix_alert_pet_time               ON alert (id_pet, triggered_at DESC);
CREATE INDEX ix_alert_zone                   ON alert (id_geo_zone) WHERE id_geo_zone IS NOT NULL;
CREATE INDEX ix_notification_user_time       ON notification (id_user, created_at DESC);
CREATE INDEX ix_notification_user_unread     ON notification (id_user) WHERE read_at IS NULL;
CREATE INDEX ix_notification_pet             ON notification (id_pet);
CREATE INDEX ix_notification_alert           ON notification (id_alert) WHERE id_alert IS NOT NULL;
CREATE INDEX ix_notification_reminder        ON notification (id_reminder) WHERE id_reminder IS NOT NULL;
CREATE INDEX ix_conversation_pet             ON conversation (id_pet);
CREATE INDEX ix_conversation_user            ON conversation (id_user);
CREATE INDEX ix_message_conversation_time    ON message (id_conversation, sent_at);
