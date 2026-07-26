package migrations

import (
	"context"
	"database/sql"

	"github.com/pressly/goose/v3"
)

func init() {
	goose.AddNamedMigrationContext("202607110001_add_video_collections.go", addVideoCollections, irreversibleMigration)
}

func addVideoCollections(ctx context.Context, tx *sql.Tx) error {
	return execStatements(ctx, tx,
		`CREATE TABLE IF NOT EXISTS "video_collection" (
			collection_id integer NOT NULL,
			video_id integer NOT NULL,
			created_at datetime,
			PRIMARY KEY (collection_id, video_id),
			CONSTRAINT fk_video_collection_collection FOREIGN KEY (collection_id) REFERENCES collection(id) ON UPDATE CASCADE ON DELETE CASCADE,
			CONSTRAINT fk_video_collection_video FOREIGN KEY (video_id) REFERENCES video(id) ON UPDATE CASCADE ON DELETE CASCADE
		)`,
		`CREATE INDEX IF NOT EXISTS idx_video_collection_video_id ON video_collection(video_id)`,
	)
}
