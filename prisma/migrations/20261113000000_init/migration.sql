-- pawrise-api-core, premier lot : chiens, races, propriétaires, colliers, pesées.
-- Tables et colonnes reprises de pawrise-doc/bdd/sql/pawrise_app_db.sql (sections 1, 4, 5, 6, 12, 13),
-- limitées à ce lot. Ce fichier est la seule source du schéma : prisma/schema.prisma le décrit
-- (index partiels et triggers : SQL uniquement).
--
-- Écarts avec le MPD :
--   E1 pet_owner.id_user sans clé étrangère : les comptes vivent dans pawrise-auth (base séparée),
--      l'API-CORE ne garde que l'identifiant (`sub` du jeton d'accès).
--   E2 pet_health_simulation : table provisoire, scénario des données de santé simulées
--      (en attendant TimescaleDB / DATA-INGESTION). À supprimer quand les vraies mesures arrivent.

-- ---------------------------------------------------------------------
-- 1. Référentiels espèces / races
-- ---------------------------------------------------------------------

CREATE TABLE species (
    species_code  varchar(20)  PRIMARY KEY,                -- RG1 : code unique et immuable
    species_name  varchar(250) NOT NULL UNIQUE
);

CREATE TABLE breed_type (
    breed_type_code  varchar(20)  PRIMARY KEY,             -- RG1
    breed_type_name  varchar(250) NOT NULL UNIQUE
);

CREATE TABLE breed (
    breed_code       varchar(20)  PRIMARY KEY,             -- RG1
    breed_name       varchar(250) NOT NULL,
    species_code     varchar(20)  NOT NULL REFERENCES species (species_code) ON DELETE RESTRICT,
    breed_type_code  varchar(20)  NOT NULL REFERENCES breed_type (breed_type_code) ON DELETE RESTRICT,
    CONSTRAINT uq_breed_name_per_species UNIQUE (species_code, breed_name)   -- RG2
);

-- ---------------------------------------------------------------------
-- 4. Animal, races, propriétaires
-- ---------------------------------------------------------------------

CREATE TABLE pet (
    id_pet                 uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    pet_name               varchar(100) NOT NULL,
    birth_date             date,                                -- RG7 : l'âge est calculé, pas stocké
    sex                    varchar(10)  NOT NULL DEFAULT 'unknown',
    is_sterilized          boolean,                             -- RG29 : NULL = inconnu
    identification_number  varchar(20)  UNIQUE,                 -- RG9 : facultatif, unique si renseigné
    coat_color             varchar(50),
    photo                  varchar(500),                        -- RG80 : fichier stocké par l'API ou clé d'exemple (sample_1…)
    height                 numeric(5,1),                        -- cm
    medical_notes          text,                                -- infos santé en texte libre
    species_code           varchar(20)  NOT NULL REFERENCES species (species_code) ON DELETE RESTRICT,
    ordinal_number         varchar(20),                         -- RG43 : véto traitant (annuaire véto : lot suivant, FK à ajouter)
    CONSTRAINT ck_pet_sex CHECK (sex IN ('male', 'female', 'unknown')),
    CONSTRAINT ck_pet_height CHECK (height > 0)
);

CREATE TABLE pet_breed (
    id_pet      uuid        NOT NULL REFERENCES pet (id_pet) ON DELETE CASCADE,
    breed_code  varchar(20) NOT NULL REFERENCES breed (breed_code) ON DELETE RESTRICT,
    is_primary  boolean     NOT NULL DEFAULT false,
    PRIMARY KEY (id_pet, breed_code)
);
-- RG4 : au plus une race principale par animal
CREATE UNIQUE INDEX uq_pet_breed_primary ON pet_breed (id_pet) WHERE is_primary;

CREATE TABLE pet_owner (
    id_user     uuid        NOT NULL,                           -- E1 : compte de pawrise-auth (`sub`), sans FK
    id_pet      uuid        NOT NULL REFERENCES pet (id_pet) ON DELETE CASCADE,
    owner_role  varchar(10) NOT NULL DEFAULT 'secondary',
    PRIMARY KEY (id_user, id_pet),
    CONSTRAINT ck_pet_owner_role CHECK (owner_role IN ('chief', 'secondary'))  -- RG15
);
-- RG73 : au plus un chef par animal (« exactement un » est assuré par l'application)
CREATE UNIQUE INDEX uq_pet_owner_chief ON pet_owner (id_pet) WHERE owner_role = 'chief';

-- ---------------------------------------------------------------------
-- 5. Colliers
-- ---------------------------------------------------------------------

CREATE TABLE collar (
    serial_number     varchar(50) PRIMARY KEY,
    hardware_version  varchar(20) NOT NULL,
    firmware_version  varchar(20) NOT NULL,
    collar_status     varchar(20) NOT NULL DEFAULT 'inactive',  -- RG81 : créé par Pawrise avant la vente, activé à l'association
    activated_at      timestamptz,
    CONSTRAINT ck_collar_status CHECK (collar_status IN ('inactive', 'active', 'retired'))
);

CREATE TABLE collar_assignment (
    id_pet         uuid        NOT NULL REFERENCES pet (id_pet) ON DELETE CASCADE,
    serial_number  varchar(50) NOT NULL REFERENCES collar (serial_number) ON DELETE RESTRICT,
    assigned_at    timestamptz NOT NULL DEFAULT now(),
    unassigned_at  timestamptz,                             -- RG22 : clôturée, jamais supprimée
    PRIMARY KEY (id_pet, serial_number, assigned_at),
    CONSTRAINT ck_collar_assignment_dates CHECK (unassigned_at IS NULL OR unassigned_at > assigned_at)
);
-- RG20 / RG21 : une seule affectation en cours par animal et par collier
CREATE UNIQUE INDEX uq_collar_assignment_active_pet    ON collar_assignment (id_pet)        WHERE unassigned_at IS NULL;
CREATE UNIQUE INDEX uq_collar_assignment_active_collar ON collar_assignment (serial_number) WHERE unassigned_at IS NULL;

-- ---------------------------------------------------------------------
-- 6. Carnet de santé (ce lot : pesées seulement, RG8)
-- ---------------------------------------------------------------------

CREATE TABLE health_entry (
    id_health_entry  uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
    entry_type       varchar(30)  NOT NULL,
    entry_date       date         NOT NULL,
    label            varchar(150) NOT NULL,
    weight           numeric(5,2),                          -- kg
    dosage           varchar(100),
    end_date         date,
    next_due_date    date,                                  -- informatif ; les rappels sont dans reminder (RG28)
    notes            text,
    id_pet           uuid         NOT NULL REFERENCES pet (id_pet) ON DELETE CASCADE,
    -- RG25 : types d'entrée
    CONSTRAINT ck_health_entry_type CHECK (entry_type IN (
        'vaccine', 'antiparasitic', 'treatment', 'consultation', 'exam',
        'surgery', 'weighing', 'allergy', 'chronic_disease')),
    -- RG26 : champs remplis selon le type
    CONSTRAINT ck_health_entry_weight   CHECK ((entry_type = 'weighing') = (weight IS NOT NULL)),
    CONSTRAINT ck_health_entry_weight_positive CHECK (weight > 0),
    CONSTRAINT ck_health_entry_dosage   CHECK (dosage IS NULL OR entry_type IN ('treatment', 'antiparasitic')),
    CONSTRAINT ck_health_entry_end_date CHECK (end_date IS NULL OR entry_type IN ('treatment', 'antiparasitic', 'allergy', 'chronic_disease')),
    CONSTRAINT ck_health_entry_dates    CHECK (end_date IS NULL OR end_date >= entry_date)
);

-- ---------------------------------------------------------------------
-- E2. Scénario des données de santé simulées (provisoire)
-- ---------------------------------------------------------------------

CREATE TABLE pet_health_simulation (
    id_pet      uuid        PRIMARY KEY REFERENCES pet (id_pet) ON DELETE CASCADE,
    scenario    varchar(10) NOT NULL DEFAULT 'normal',
    updated_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_pet_health_simulation_scenario CHECK (scenario IN ('normal', 'anomaly'))
);

-- ---------------------------------------------------------------------
-- 12. Index de performance (PostgreSQL n'indexe pas les FK automatiquement)
-- ---------------------------------------------------------------------

CREATE INDEX ix_breed_species                ON breed (species_code);
CREATE INDEX ix_breed_breed_type             ON breed (breed_type_code);
CREATE INDEX ix_pet_species                  ON pet (species_code);
CREATE INDEX ix_pet_breed_breed              ON pet_breed (breed_code);
CREATE INDEX ix_pet_owner_pet                ON pet_owner (id_pet);
CREATE INDEX ix_collar_assignment_collar     ON collar_assignment (serial_number);
CREATE INDEX ix_health_entry_pet_date        ON health_entry (id_pet, entry_date DESC);

-- ---------------------------------------------------------------------
-- 13. Triggers
-- ---------------------------------------------------------------------

-- RG16 : suppression du dernier propriétaire → suppression de l'animal et de ses données
CREATE FUNCTION fn_delete_orphan_pet() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM pet p
    WHERE p.id_pet = OLD.id_pet
      AND NOT EXISTS (SELECT 1 FROM pet_owner po WHERE po.id_pet = OLD.id_pet);
    RETURN NULL;
END;
$$;

CREATE TRIGGER trg_pet_owner_delete_orphan_pet
AFTER DELETE ON pet_owner
FOR EACH ROW EXECUTE FUNCTION fn_delete_orphan_pet();

-- RG23 : seul un collier actif peut être affecté
CREATE FUNCTION fn_check_collar_active() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM collar c
        WHERE c.serial_number = NEW.serial_number AND c.collar_status = 'active'
    ) THEN
        RAISE EXCEPTION 'RG23 : le collier % n''est pas actif', NEW.serial_number;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_collar_assignment_check_active
BEFORE INSERT ON collar_assignment
FOR EACH ROW EXECUTE FUNCTION fn_check_collar_active();
