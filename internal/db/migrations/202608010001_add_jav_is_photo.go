package migrations

import (
	"context"
	"database/sql"
	"fmt"
	"strings"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext("202608010001_add_jav_is_photo.go", addJavIsPhoto, irreversibleMigration)
}

func addJavIsPhoto(ctx context.Context, tx *sql.Tx) error {
	matches, err := javTableMatchesModelWithIsPhoto(ctx, tx)
	if err != nil || matches {
		return err
	}
	return rebuildJavTableWithIsPhoto(ctx, tx)
}

func javTableMatchesModelWithIsPhoto(ctx context.Context, tx *sql.Tx) (bool, error) {
	expected := []string{
		"id", "code", "title", "title_en", "studio_id", "series_id", "series_en_id",
		"release_unix", "duration_min", "fetched_at",
		"title_locked", "title_en_locked", "studio_locked", "series_locked", "series_en_locked", "tags_locked",
		"metadata_only", "is_photo", "is_delete", "created_at", "updated_at",
	}
	columns, err := tableColumnNames(ctx, tx, "jav")
	if err != nil {
		return false, err
	}
	if len(columns) != len(expected) {
		return false, nil
	}
	for i, name := range expected {
		if !strings.EqualFold(columns[i], name) {
			return false, nil
		}
	}
	return true, nil
}

func rebuildJavTableWithIsPhoto(ctx context.Context, tx *sql.Tx) error {
	hasIsPhoto, err := columnExists(ctx, tx, "jav", "is_photo")
	if err != nil {
		return err
	}
	isPhotoSelect := "0"
	if hasIsPhoto {
		isPhotoSelect = "COALESCE(is_photo, 0)"
	}
	const columns = `"id", "code", "title", "title_en", "studio_id", "series_id", "series_en_id", "release_unix", "duration_min", "fetched_at", "title_locked", "title_en_locked", "studio_locked", "series_locked", "series_en_locked", "tags_locked", "metadata_only", "is_photo", "is_delete", "created_at", "updated_at"`
	return execStatements(ctx, tx,
		`DROP TABLE IF EXISTS "__new_jav"`,
		`CREATE TABLE "__new_jav" (
			id integer PRIMARY KEY AUTOINCREMENT,
			code text,
			title text,
			title_en text,
			studio_id integer,
			series_id integer,
			series_en_id integer,
			release_unix integer,
			duration_min integer,
			fetched_at datetime,
			title_locked numeric NOT NULL DEFAULT 0,
			title_en_locked numeric NOT NULL DEFAULT 0,
			studio_locked numeric NOT NULL DEFAULT 0,
			series_locked numeric NOT NULL DEFAULT 0,
			series_en_locked numeric NOT NULL DEFAULT 0,
			tags_locked numeric NOT NULL DEFAULT 0,
			metadata_only numeric NOT NULL DEFAULT 0,
			is_photo numeric NOT NULL DEFAULT 0,
			is_delete numeric NOT NULL DEFAULT 0,
			created_at datetime,
			updated_at datetime,
			CONSTRAINT fk_jav_studio FOREIGN KEY (studio_id) REFERENCES jav_studio(id) ON UPDATE CASCADE ON DELETE SET NULL,
			CONSTRAINT fk_jav_series FOREIGN KEY (series_id) REFERENCES jav_series(id) ON UPDATE CASCADE ON DELETE SET NULL,
			CONSTRAINT fk_jav_series_en FOREIGN KEY (series_en_id) REFERENCES jav_series(id) ON UPDATE CASCADE ON DELETE SET NULL
		)`,
		fmt.Sprintf(`INSERT INTO "__new_jav" (`+columns+`)
		 SELECT
			id, code, title, title_en, studio_id, series_id, series_en_id, release_unix, duration_min, fetched_at,
			COALESCE(title_locked, 0),
			COALESCE(title_en_locked, 0),
			COALESCE(studio_locked, 0),
			COALESCE(series_locked, 0),
			COALESCE(series_en_locked, 0),
			COALESCE(tags_locked, 0),
			COALESCE(metadata_only, 0),
			%s,
			COALESCE(is_delete, 0),
			created_at, updated_at
		 FROM "jav"`, isPhotoSelect),
		`DROP TABLE "jav"`,
		`ALTER TABLE "__new_jav" RENAME TO "jav"`,
		`CREATE UNIQUE INDEX IF NOT EXISTS idx_jav_code ON jav(code)`,
		`CREATE INDEX IF NOT EXISTS idx_jav_studio_id ON jav(studio_id)`,
		`CREATE INDEX IF NOT EXISTS idx_jav_series_id ON jav(series_id)`,
		`CREATE INDEX IF NOT EXISTS idx_jav_series_en_id ON jav(series_en_id)`,
		`CREATE INDEX IF NOT EXISTS idx_jav_metadata_only ON jav(metadata_only)`,
		`CREATE INDEX IF NOT EXISTS idx_jav_is_photo ON jav(is_photo)`,
		`CREATE INDEX IF NOT EXISTS idx_jav_is_delete ON jav(is_delete)`,
	)
}
