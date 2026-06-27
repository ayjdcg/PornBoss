import { useCallback, useEffect, useState } from 'react'
import { Button, TextField } from '@mui/material'
import { deleteJavMetadata, fetchJavMetadataByCode, fetchJavs, restoreJavMetadata } from '@/api'
import { getJavDisplayTitle } from '@/utils/jav'
import { zh } from '@/utils/i18n'

function JavMetadataRow({
  item,
  javMetadataLanguage,
  onViewInCatalog,
  onDelete,
  onRestore,
  busyId,
  deleted = false,
}) {
  const savedCode = String(item.code || '').trim()
  const cover = savedCode ? `/jav/${encodeURIComponent(savedCode)}/cover` : null
  const title = getJavDisplayTitle(item, javMetadataLanguage)
  const itemId = Number(item.id)
  const busy = busyId === itemId

  return (
    <li className="flex gap-3 rounded-lg border border-gray-200 bg-white p-3 shadow-sm">
      <div className="h-24 w-36 shrink-0 overflow-hidden rounded-md bg-gray-100">
        {cover ? (
          <img src={cover} alt={savedCode} className="h-full w-full object-cover" loading="lazy" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-xs font-semibold text-gray-500">
            {savedCode || '—'}
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-gray-900">{savedCode}</span>
          {deleted ? (
            <span className="rounded bg-gray-500/90 px-1.5 py-0.5 text-[10px] font-semibold text-white">
              {zh('已删除', 'Deleted')}
            </span>
          ) : item.metadata_only ? (
            <span className="rounded bg-amber-500/90 px-1.5 py-0.5 text-[10px] font-semibold text-white">
              {zh('仅信息', 'Info only')}
            </span>
          ) : (
            <span className="rounded bg-emerald-600/90 px-1.5 py-0.5 text-[10px] font-semibold text-white">
              {zh('已有视频', 'Has video')}
            </span>
          )}
        </div>
        <p className="mt-1 line-clamp-2 text-sm text-gray-700">{title}</p>
        {item.studio?.name ? <p className="mt-1 text-xs text-gray-500">{item.studio.name}</p> : null}
        <div className="mt-2 flex flex-wrap gap-2">
          {!deleted ? (
            <>
              <Button size="small" variant="outlined" onClick={() => onViewInCatalog?.(savedCode, true)}>
                {zh('在图鉴中查看', 'View in catalog')}
              </Button>
              {itemId > 0 && item.metadata_only ? (
                <Button
                  size="small"
                  color="error"
                  variant="outlined"
                  disabled={busy}
                  onClick={() => onDelete?.(item)}
                >
                  {busy ? zh('删除中…', 'Deleting…') : zh('删除', 'Delete')}
                </Button>
              ) : null}
            </>
          ) : (
            <Button
              size="small"
              variant="contained"
              disabled={busy}
              onClick={() => onRestore?.(item)}
            >
              {busy ? zh('恢复中…', 'Restoring…') : zh('恢复', 'Restore')}
            </Button>
          )}
        </div>
      </div>
    </li>
  )
}

export default function JavMetadataImportView({ onViewInCatalog, javMetadataLanguage = 'zh' }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [busyId, setBusyId] = useState(0)
  const [error, setError] = useState('')
  const [recent, setRecent] = useState([])
  const [trash, setTrash] = useState([])
  const [trashLoading, setTrashLoading] = useState(false)

  const loadTrash = useCallback(async () => {
    setTrashLoading(true)
    try {
      const resp = await fetchJavs({
        limit: 100,
        offset: 0,
        hasVideo: 'no',
        deleted: 'only',
        sort: 'recent',
      })
      setTrash(resp.items || [])
    } catch {
      setTrash([])
    } finally {
      setTrashLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadTrash()
  }, [loadTrash])

  const handleImport = async () => {
    const trimmed = code.trim()
    if (!trimmed) return
    setBusy(true)
    setError('')
    try {
      const resp = await fetchJavMetadataByCode(trimmed)
      const jav = resp?.jav || {}
      const savedCode = String(jav.code || trimmed).trim()
      setRecent((prev) => {
        const next = [{ ...jav, fetchedAt: Date.now() }, ...prev.filter((x) => x.code !== savedCode)]
        return next.slice(0, 20)
      })
      setCode('')
      await loadTrash()
    } catch (e) {
      setError(e.message || zh('抓取失败', 'Fetch failed'))
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async (item) => {
    const id = Number(item?.id)
    if (!Number.isFinite(id) || id <= 0) return
    setBusyId(id)
    setError('')
    try {
      await deleteJavMetadata(id)
      setRecent((prev) => prev.filter((x) => Number(x.id) !== id))
      await loadTrash()
    } catch (e) {
      setError(e.message || zh('删除失败', 'Delete failed'))
    } finally {
      setBusyId(0)
    }
  }

  const handleRestore = async (item) => {
    const id = Number(item?.id)
    if (!Number.isFinite(id) || id <= 0) return
    setBusyId(id)
    setError('')
    try {
      await restoreJavMetadata(id)
      await loadTrash()
    } catch (e) {
      setError(e.message || zh('恢复失败', 'Restore failed'))
    } finally {
      setBusyId(0)
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-gray-900">{zh('图鉴入库', 'Catalog import')}</h1>
        <p className="mt-2 text-sm text-gray-600">
          {zh(
            '输入番号抓取元数据入库，标记为「仅信息」。不需要时可逻辑删除，日后可在回收站恢复；重新抓取同一番号也会自动恢复。',
            'Scrape metadata by code as info-only entries. Soft-delete when unneeded and restore later from trash; re-importing the same code also restores it.'
          )}
        </p>
      </div>

      <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-4 shadow-sm">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
          <TextField
            size="small"
            fullWidth
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder={zh('例如 IPX-811', 'e.g. IPX-811')}
            disabled={busy}
            label={zh('番号', 'Catalog code')}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void handleImport()
              }
            }}
          />
          <Button
            variant="contained"
            color="success"
            onClick={() => void handleImport()}
            disabled={busy || !code.trim()}
            sx={{ minWidth: 120, whiteSpace: 'nowrap' }}
          >
            {busy ? zh('抓取中…', 'Fetching…') : zh('抓取入库', 'Fetch & save')}
          </Button>
        </div>
        {error ? <p className="mt-3 text-sm text-red-700">{error}</p> : null}
      </div>

      {recent.length > 0 ? (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-gray-800">
            {zh('本次会话已入库', 'Saved this session')}
          </h2>
          <ul className="space-y-3">
            {recent.map((item) => (
              <JavMetadataRow
                key={`${item.code}-${item.fetchedAt}`}
                item={item}
                javMetadataLanguage={javMetadataLanguage}
                onViewInCatalog={onViewInCatalog}
                onDelete={handleDelete}
                busyId={busyId}
              />
            ))}
          </ul>
        </div>
      ) : null}

      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-gray-800">{zh('回收站', 'Trash')}</h2>
        {trashLoading ? (
          <p className="text-sm text-gray-500">{zh('加载中…', 'Loading…')}</p>
        ) : trash.length === 0 ? (
          <p className="text-sm text-gray-500">{zh('暂无已删除的图鉴信息', 'No deleted catalog entries')}</p>
        ) : (
          <ul className="space-y-3">
            {trash.map((item) => (
              <JavMetadataRow
                key={item.id}
                item={item}
                javMetadataLanguage={javMetadataLanguage}
                onRestore={handleRestore}
                busyId={busyId}
                deleted
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
