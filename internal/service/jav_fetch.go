package service

import (
	"context"
	"errors"
	"strings"

	"pornboss/internal/common/logging"
	"pornboss/internal/db"
	"pornboss/internal/jav"
	"pornboss/internal/models"
)

// FetchJavMetadataByCode looks up a catalog code via metadata providers and saves it as metadata-only when no local video is linked.
func FetchJavMetadataByCode(ctx context.Context, code string) (*models.Jav, error) {
	code = strings.TrimSpace(code)
	if code == "" {
		return nil, errors.New("code is required")
	}

	providers := []jav.Provider{
		jav.PreferredProvider(),
		jav.ProviderJavBus,
		jav.ProviderJavDatabase,
		jav.ProviderAvmoo,
	}
	seen := make(map[jav.Provider]struct{}, len(providers))
	var info *jav.JavInfo
	var lastErr error
	for _, provider := range providers {
		if provider == jav.ProviderUnknown {
			continue
		}
		if _, ok := seen[provider]; ok {
			continue
		}
		seen[provider] = struct{}{}

		candidate, err := jav.LookupJavByCode(code, provider)
		if err != nil {
			if errors.Is(err, jav.ResourceNotFonud) {
				continue
			}
			lastErr = err
			logging.Error("fetch jav metadata failed provider=%s code=%s err=%v", provider.String(), code, err)
			continue
		}
		if candidate == nil {
			continue
		}
		info = candidate
		break
	}
	if info == nil {
		if lastErr != nil {
			return nil, lastErr
		}
		return nil, jav.ResourceNotFonud
	}

	rec, err := db.SaveJavMetadataOnly(ctx, info)
	if err != nil {
		return nil, err
	}
	enqueueCover(info.Code)
	return rec, nil
}
