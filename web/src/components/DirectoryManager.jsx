import { useEffect, useState } from 'react'

import { pickDirectory } from '@/api'
import { zh } from '@/utils/i18n'

function isWindowsPlatform() {
  if (typeof navigator === 'undefined') return false

  const platform =
    navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || ''

  return /windows/i.test(String(platform))
}

export default function DirectoryManager({
  open,
  directories,
  enabledDirectoryIds = [],
  onEnabledDirectoryIdsChange,
  onCreate,
  onSync,
  onUpdate,
  onDelete,
}) {
  const [path, setPath] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [syncPhase, setSyncPhase] = useState('')
  const [syncMessage, setSyncMessage] = useState('')

  const [editId, setEditId] = useState(null)
  const [editPath, setEditPath] = useState('')
  const [rowErrorId, setRowErrorId] = useState(null)
  const [rowErrorMsg, setRowErrorMsg] = useState('')
  const [savingId, setSavingId] = useState(null)
  const [deletingId, setDeletingId] = useState(null)
  const windowsPlatform = isWindowsPlatform()
  const pathPlaceholder = windowsPlatform
    ? zh('输入目录路径，例如 D:\\Videos', 'Enter a folder path, e.g. D:\\Videos')
    : zh('输入目录路径，例如 /Volumes/Videos', 'Enter a folder path, e.g. /Volumes/Videos')
  const pathHelperText = zh(
    '建议优先使用“选择目录”，也可以手动输入完整目录路径。',
    'Use "Choose directory" when possible, or enter the full folder path manually.'
  )
  const enabledSet = new Set((enabledDirectoryIds || []).map((id) => Number(id)))
  const activeDirectoryIds = directories.filter((d) => !d.is_delete).map((d) => d.id)
  const allEnabled =
    activeDirectoryIds.length > 0 && activeDirectoryIds.every((id) => enabledSet.has(id))
  const filtered = activeDirectoryIds.length > 0 && !allEnabled

  const setDirectoryEnabled = (id, checked) => {
    const next = new Set(enabledSet)
    if (checked) {
      next.add(id)
    } else {
      next.delete(id)
    }
    onEnabledDirectoryIdsChange?.(Array.from(next))
  }

  useEffect(() => {
    if (open) {
      setPath('')
      setError('')
      setAdding(false)
      setSyncing(false)
      setSyncPhase('')
      setSyncMessage('')
      setEditId(null)
      setEditPath('')
      setRowErrorId(null)
      setRowErrorMsg('')
    }
  }, [open])

  const handlePick = async ({ setValue, setErr, setRowId }) => {
    setError('')
    setPicking(true)
    try {
      const data = await pickDirectory()
      const picked = data?.path?.trim()
      if (!picked) {
        throw new Error(zh('未获取到目录路径', 'No directory path returned'))
      }
      setValue?.(picked)
    } catch (err) {
      if (setErr) {
        setErr(err.message || zh('选择目录失败', 'Directory selection failed'))
      } else {
        setError(err.message || zh('选择目录失败', 'Directory selection failed'))
      }
      if (setRowId) {
        setRowId()
      }
    } finally {
      setPicking(false)
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    if (!path.trim()) {
      setError(zh('路径不能为空', 'Path cannot be empty'))
      return
    }
    setSubmitting(true)
    try {
      await onCreate?.({ path: path.trim() })
      setPath('')
      setAdding(false)
    } catch (err) {
      setError(err.message || zh('创建失败', 'Create failed'))
    } finally {
      setSubmitting(false)
    }
  }

  const startEdit = (dir) => {
    setEditId(dir.id)
    setEditPath(dir.path || '')
    setRowErrorId(null)
    setRowErrorMsg('')
  }

  const cancelEdit = () => {
    setEditId(null)
    setEditPath('')
    setRowErrorId(null)
    setRowErrorMsg('')
  }

  const handleEditSubmit = async (e) => {
    if (e?.preventDefault) e.preventDefault()
    if (!editId) return
    const trimmed = editPath.trim()
    if (!trimmed) {
      setRowErrorId(editId)
      setRowErrorMsg(zh('路径不能为空', 'Path cannot be empty'))
      return
    }
    setSavingId(editId)
    setRowErrorId(null)
    setRowErrorMsg('')
    try {
      await onUpdate?.(editId, { path: trimmed })
      cancelEdit()
    } catch (err) {
      setRowErrorId(editId)
      setRowErrorMsg(err.message || zh('更新失败', 'Update failed'))
    } finally {
      setSavingId(null)
    }
  }

  const handleDelete = async (dir) => {
    if (!dir?.id || dir.is_delete) return
    const ok = window.confirm(
      zh(
        '删除后将不再扫描该目录，该目录下的文件位置会不可用。确认删除？',
        'This directory will no longer be scanned and file locations under it will become unavailable. Delete it?'
      )
    )
    if (!ok) return
    setRowErrorId(null)
    setRowErrorMsg('')
    setDeletingId(dir.id)
    try {
      await onDelete?.(dir.id)
      if (editId === dir.id) {
        cancelEdit()
      }
    } catch (err) {
      setRowErrorId(dir.id)
      setRowErrorMsg(err.message || zh('删除失败', 'Delete failed'))
    } finally {
      setDeletingId(null)
    }
  }

  const handleSync = async () => {
    setError('')
    setSyncPhase('directories')
    setSyncMessage('')
    setSyncing(true)
    try {
      const summary = await onSync?.({
        onProgress: (status) => setSyncPhase(status?.phase || ''),
      })
      setSyncMessage(
        zh(
          `同步完成：扫描 ${summary?.files_seen ?? 0} 个视频，新增 ${summary?.inserted ?? 0} 个，更新 ${summary?.updated ?? 0} 个，移除 ${summary?.removed ?? 0} 个。`,
          `Sync complete: ${summary?.files_seen ?? 0} videos scanned, ${summary?.inserted ?? 0} added, ${summary?.updated ?? 0} updated, and ${summary?.removed ?? 0} removed.`
        )
      )
    } catch (err) {
      setError(err.message || zh('同步失败', 'Sync failed'))
    } finally {
      setSyncing(false)
      setSyncPhase('')
    }
  }

  const syncPhaseText =
    syncPhase === 'jav_links'
      ? zh('视频已入库，正在关联 JAV…', 'Videos added; linking JAV records...')
      : syncPhase === 'jav_metadata'
        ? zh('正在补全 JAV 元数据…', 'Updating JAV metadata...')
        : syncPhase === 'idol_profiles'
          ? zh('正在补全女优资料…', 'Updating idol profiles...')
          : zh('正在扫描视频目录…', 'Scanning video directories...')

  return (
    <div className="space-y-3">
      {directories.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border bg-sky-50 px-3 py-2">
          <div className="text-xs font-medium text-sky-800">
            {filtered
              ? enabledSet.size === 0
                ? zh('所有目录已停用，不显示内容', 'All directories disabled, showing no content')
                : zh(`启用 ${enabledSet.size} 个目录`, `${enabledSet.size} directories enabled`)
              : zh('所有目录已启用，显示全部内容', 'All directories enabled, showing all content')}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onEnabledDirectoryIdsChange?.(activeDirectoryIds)}
              className="rounded border border-sky-200 bg-white px-2 py-1 text-xs text-sky-700 hover:bg-sky-100"
            >
              {zh('全部启用', 'Enable all')}
            </button>
            <button
              type="button"
              onClick={() => onEnabledDirectoryIdsChange?.([])}
              className="rounded border border-sky-200 bg-white px-2 py-1 text-xs text-sky-700 hover:bg-sky-100"
            >
              {zh('全部停用', 'Disable all')}
            </button>
          </div>
        </div>
      )}
      <div className="divide-y rounded border">
        {directories.length === 0 && (
          <div className="p-3 text-sm text-gray-500">
            {zh(
              '还没有添加目录。添加目录后，请点击“同步全部”扫描其中的视频。',
              'No directories yet. Add a directory, then click "Sync all" to scan its videos.'
            )}
          </div>
        )}
        {directories.map((d) => {
          const isEditing = editId === d.id
          const working = savingId === d.id || deletingId === d.id
          return (
            <div
              key={d.id}
              className={`flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between ${
                isEditing ? 'rounded border bg-gray-50' : ''
              }`}
            >
              <div className="min-w-0 space-y-1">
                <label className="flex min-w-0 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={enabledSet.has(d.id)}
                    onChange={(e) => setDirectoryEnabled(d.id, e.target.checked)}
                    disabled={d.is_delete || syncing}
                    className="h-4 w-4 rounded border-gray-300 text-blue-600"
                    aria-label={zh(`启用目录 ${d.path}`, `Enable directory ${d.path}`)}
                  />
                  <span className="text-xs text-gray-500">{zh('启用此目录', 'Enabled')}</span>
                </label>
                {!isEditing ? (
                  <div className="truncate text-sm font-medium">{d.path}</div>
                ) : (
                  <form onSubmit={handleEditSubmit} className="space-y-2">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <input
                        value={editPath}
                        onChange={(e) => setEditPath(e.target.value)}
                        className="w-full rounded border px-3 py-2 text-sm sm:min-w-[420px] sm:flex-1"
                        placeholder={pathPlaceholder}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setRowErrorId(null)
                          setRowErrorMsg('')
                          handlePick({
                            setValue: setEditPath,
                            setErr: setRowErrorMsg,
                            setRowId: () => setRowErrorId(editId),
                          })
                        }}
                        disabled={picking || working}
                        className="rounded border px-3 py-2 text-sm hover:bg-gray-100 disabled:opacity-60"
                      >
                        {picking ? zh('选择中…', 'Picking...') : zh('选择目录', 'Choose directory')}
                      </button>
                    </div>
                    <div className="text-xs text-blue-700">{pathHelperText}</div>
                  </form>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  {d.missing && (
                    <span className="inline-flex items-center rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">
                      {zh('目录缺失', 'Missing')}
                    </span>
                  )}
                  {d.is_delete && (
                    <span className="inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700">
                      {zh('已删除', 'Deleted')}
                    </span>
                  )}
                </div>
                {rowErrorId === d.id && rowErrorMsg && (
                  <div className="text-xs text-red-600">{rowErrorMsg}</div>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                {!isEditing ? (
                  <>
                    <button
                      type="button"
                      onClick={() => startEdit(d)}
                      disabled={d.is_delete || working || syncing}
                      className="rounded border px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50 disabled:opacity-60"
                    >
                      {zh('编辑', 'Edit')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(d)}
                      disabled={d.is_delete || working || syncing}
                      className="rounded border px-3 py-1.5 text-xs text-red-700 hover:bg-red-50 disabled:opacity-60"
                    >
                      {deletingId === d.id ? zh('删除中…', 'Deleting...') : zh('删除', 'Delete')}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={handleEditSubmit}
                      disabled={working}
                      className="rounded bg-blue-600 px-3 py-1.5 text-xs text-white disabled:opacity-60"
                    >
                      {savingId === d.id ? zh('保存中…', 'Saving...') : zh('保存', 'Save')}
                    </button>
                    <button
                      type="button"
                      onClick={cancelEdit}
                      disabled={working}
                      className="rounded border px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50 disabled:opacity-60"
                    >
                      {zh('取消', 'Cancel')}
                    </button>
                  </>
                )}
              </div>
            </div>
          )
        })}
      </div>
      {adding && (
        <form onSubmit={handleSubmit} className="flex flex-col gap-2 rounded border bg-gray-50 p-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              id="dir-path-input"
              value={path}
              onChange={(e) => setPath(e.target.value)}
              placeholder={pathPlaceholder}
              className="flex-1 rounded border px-3 py-2"
            />
            <button
              type="button"
              onClick={() => handlePick({ setValue: setPath, setErr: setError })}
              disabled={picking || submitting}
              className="rounded border px-3 py-2 text-sm hover:bg-gray-100 disabled:opacity-60"
            >
              {picking ? zh('选择中…', 'Picking...') : zh('选择目录', 'Choose directory')}
            </button>
          </div>
          <div className="text-xs text-blue-700">{pathHelperText}</div>
          {error && <div className="text-sm text-red-600">{error}</div>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setAdding(false)
                setPath('')
                setError('')
              }}
              className="rounded border px-3 py-1.5 text-sm hover:bg-gray-50"
            >
              {zh('取消', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={submitting || picking}
              className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white disabled:opacity-60"
            >
              {submitting ? zh('创建中…', 'Creating...') : zh('保存', 'Save')}
            </button>
          </div>
        </form>
      )}
      {error && !adding && <div className="text-sm text-red-600">{error}</div>}
      {syncing && <div className="text-sm text-sky-700">{syncPhaseText}</div>}
      {syncMessage && <div className="text-sm text-emerald-700">{syncMessage}</div>}
      {!adding && (
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={handleSync}
            disabled={syncing || directories.length === 0}
            className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white disabled:opacity-60"
          >
            {syncing ? zh('同步中…', 'Syncing...') : zh('同步全部', 'Sync all')}
          </button>
          <button
            type="button"
            onClick={() => {
              setAdding(true)
              setError('')
            }}
            disabled={syncing}
            className="rounded border px-3 py-1.5 text-sm hover:bg-gray-50"
          >
            {zh('添加目录', 'Add Directory')}
          </button>
        </div>
      )}
    </div>
  )
}
