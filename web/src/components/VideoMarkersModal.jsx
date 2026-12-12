import { useCallback, useEffect, useMemo, useState } from 'react'
import CloseIcon from '@mui/icons-material/Close'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import { IconButton, Tooltip } from '@mui/material'
import {
  createVideoMarker,
  deleteVideoMarker,
  exportVideoClip,
  fetchVideoMarkers,
  revealVideoLocation,
  updateVideoMarker,
} from '@/api'
import { getVideoDisplayName } from '@/utils/display'
import { zh } from '@/utils/i18n'
import { formatPlaybackTime, parsePlaybackTimeInput } from '@/utils/playbackTime'

const CLIP_GIB = 1024 ** 3
const CLIP_MIB = 1024 ** 2
const CLIP_WARN_BYTES = CLIP_GIB
const CLIP_LARGE_BYTES = 4 * CLIP_GIB
const CLIP_WARN_SPAN_SEC = 15 * 60

function formatClipSize(bytes) {
  const value = Number(bytes)
  if (!Number.isFinite(value) || value < 0) return ''
  if (value === 0) return '0 MB'
  if (value >= CLIP_GIB) {
    const gb = value / CLIP_GIB
    return `${gb >= 10 ? gb.toFixed(0) : gb.toFixed(1)} GB`
  }
  return `${Math.max(1, Math.round(value / CLIP_MIB))} MB`
}

function estimateClipBytes(fileSize, durationSec, startSec, endSec) {
  const size = Number(fileSize)
  const duration = Number(durationSec)
  const span = endSec - startSec
  if (!Number.isFinite(size) || size <= 0 || !Number.isFinite(duration) || duration <= 0 || span <= 0) {
    return null
  }
  return Math.round(size * Math.min(1, span / duration))
}

function clipWarningLevel(spanSec, estimatedBytes, fileSize) {
  if (estimatedBytes == null) return 'unknown'
  const halfFile = Number(fileSize) > 0 && estimatedBytes > Number(fileSize) * 0.5
  if (estimatedBytes >= CLIP_LARGE_BYTES || halfFile) return 'large'
  if (estimatedBytes >= CLIP_WARN_BYTES || spanSec >= CLIP_WARN_SPAN_SEC) return 'medium'
  return 'small'
}

function MarkerTimeline({ durationSec, markers, selectedIds, clipStart, clipEnd, onToggle }) {
  const duration = Number(durationSec)
  const hasDuration = Number.isFinite(duration) && duration > 0
  const maxTime = hasDuration
    ? duration
    : Math.max(...markers.map((item) => item.time_sec), 1)
  const leftOf = (timeSec) => `${Math.min(100, Math.max(0, (timeSec / maxTime) * 100))}%`
  const hasSpan = clipStart && clipEnd && clipEnd.time_sec > clipStart.time_sec

  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
      <div className="mb-2 text-xs font-medium text-gray-600">
        {zh('时间轴', 'Timeline')}
        {hasDuration ? (
          <span className="ml-2 text-gray-400">({formatPlaybackTime(duration)})</span>
        ) : (
          <span className="ml-2 text-gray-400">
            ({zh('时长未知，按比例展示', 'Unknown duration, shown proportionally')})
          </span>
        )}
      </div>
      <div className="relative h-10 rounded-md bg-gray-300/80">
        <div className="absolute inset-y-0 left-0 right-0 rounded-md bg-gradient-to-r from-sky-200/70 to-sky-400/50" />
        {hasSpan ? (
          <div
            className="absolute inset-y-1 z-0 rounded-sm bg-amber-400/80"
            style={{
              left: leftOf(clipStart.time_sec),
              width: `${Math.max(0, ((clipEnd.time_sec - clipStart.time_sec) / maxTime) * 100)}%`,
            }}
          />
        ) : null}
        {markers.map((marker) => {
          const selected = selectedIds.includes(marker.id)
          return (
            <Tooltip
              key={marker.id}
              title={`${formatPlaybackTime(marker.time_sec)} — ${marker.note}`}
            >
              <button
                type="button"
                className={`absolute top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 shadow hover:scale-110 ${
                  selected
                    ? 'h-4 w-4 border-sky-700 bg-amber-300 ring-2 ring-sky-500'
                    : 'h-3.5 w-3.5 border-white bg-amber-500 hover:bg-amber-400'
                }`}
                style={{ left: leftOf(marker.time_sec) }}
                aria-label={marker.note}
                aria-pressed={selected}
                onClick={() => onToggle?.(marker.id)}
              />
            </Tooltip>
          )
        })}
      </div>
      <p className="mt-2 text-xs text-gray-500">
        {zh('点两个黄点，导出它们之间的片段。', 'Select two markers to export the span between them.')}
      </p>
    </div>
  )
}

export default function VideoMarkersModal({ video, onClose, onPlayAtTime }) {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [timeInput, setTimeInput] = useState('0:00')
  const [noteInput, setNoteInput] = useState('')
  const [saving, setSaving] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [editTimeInput, setEditTimeInput] = useState('')
  const [editNoteInput, setEditNoteInput] = useState('')
  const [deletingId, setDeletingId] = useState(null)
  const [selectedIds, setSelectedIds] = useState([])
  const [confirmingExport, setConfirmingExport] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportResult, setExportResult] = useState(null)
  const [revealing, setRevealing] = useState(false)

  const open = Boolean(video?.id)
  const title = useMemo(() => getVideoDisplayName(video), [video])
  const durationSec = Number(video?.duration_sec)

  const reload = useCallback(async () => {
    if (!video?.id) return
    setLoading(true)
    setError('')
    try {
      const next = await fetchVideoMarkers(video.id)
      setItems(next)
    } catch (err) {
      setError(err?.message || zh('加载时间点标记失败', 'Failed to load video markers'))
    } finally {
      setLoading(false)
    }
  }, [video?.id])

  useEffect(() => {
    if (!open) return undefined
    setItems([])
    setTimeInput('0:00')
    setNoteInput('')
    setEditingId(null)
    setDeletingId(null)
    setSelectedIds([])
    setConfirmingExport(false)
    setExporting(false)
    setExportResult(null)
    reload()
    return undefined
  }, [open, reload])

  const handleCreate = async (event) => {
    event.preventDefault()
    if (!video?.id || saving) return
    const timeSec = parsePlaybackTimeInput(timeInput)
    if (timeSec == null) {
      setError(zh('时间格式无效，请使用 mm:ss 或 h:mm:ss', 'Invalid time, use mm:ss or h:mm:ss'))
      return
    }
    const note = noteInput.trim()
    if (!note) {
      setError(zh('请填写说明', 'Please enter a note'))
      return
    }
    setSaving(true)
    setError('')
    try {
      const created = await createVideoMarker(video.id, { timeSec, note })
      setItems((prev) => [...prev, created].sort((a, b) => a.time_sec - b.time_sec || a.id - b.id))
      setNoteInput('')
    } catch (err) {
      setError(err?.message || zh('添加失败', 'Failed to add marker'))
    } finally {
      setSaving(false)
    }
  }

  const startEdit = (marker) => {
    setEditingId(marker.id)
    setEditTimeInput(formatPlaybackTime(marker.time_sec))
    setEditNoteInput(marker.note)
    setError('')
  }

  const cancelEdit = () => {
    setEditingId(null)
    setEditTimeInput('')
    setEditNoteInput('')
  }

  const saveEdit = async (markerId) => {
    if (!video?.id || saving) return
    const timeSec = parsePlaybackTimeInput(editTimeInput)
    if (timeSec == null) {
      setError(zh('时间格式无效', 'Invalid time format'))
      return
    }
    const note = editNoteInput.trim()
    if (!note) {
      setError(zh('请填写说明', 'Please enter a note'))
      return
    }
    setSaving(true)
    setError('')
    try {
      const updated = await updateVideoMarker(video.id, markerId, { timeSec, note })
      setItems((prev) =>
        prev
          .map((item) => (item.id === markerId ? updated : item))
          .sort((a, b) => a.time_sec - b.time_sec || a.id - b.id)
      )
      cancelEdit()
    } catch (err) {
      setError(err?.message || zh('更新失败', 'Failed to update marker'))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (markerId) => {
    if (!video?.id || deletingId) return
    setDeletingId(markerId)
    setError('')
    try {
      await deleteVideoMarker(video.id, markerId)
      setItems((prev) => prev.filter((item) => item.id !== markerId))
      setSelectedIds((prev) => prev.filter((id) => id !== markerId))
      if (editingId === markerId) cancelEdit()
    } catch (err) {
      setError(err?.message || zh('删除失败', 'Failed to delete marker'))
    } finally {
      setDeletingId(null)
    }
  }

  const toggleClipEndpoint = (markerId) => {
    setConfirmingExport(false)
    setExportResult(null)
    setError('')
    setSelectedIds((prev) => {
      if (prev.includes(markerId)) return prev.filter((id) => id !== markerId)
      if (prev.length < 2) return [...prev, markerId]
      return [prev[0], markerId]
    })
  }

  const selectedMarkers = selectedIds
    .map((id) => items.find((item) => item.id === id))
    .filter(Boolean)
  const orderedSelection = [...selectedMarkers].sort(
    (a, b) => a.time_sec - b.time_sec || a.id - b.id
  )
  const clipStart = orderedSelection.length === 2 ? orderedSelection[0] : null
  const clipEnd = orderedSelection.length === 2 ? orderedSelection[1] : null
  const clipSpanSec = clipStart && clipEnd ? clipEnd.time_sec - clipStart.time_sec : 0
  const estimatedBytes =
    clipSpanSec > 0 ? estimateClipBytes(video?.size, durationSec, clipStart.time_sec, clipEnd.time_sec) : null
  const warningLevel =
    clipSpanSec > 0 ? clipWarningLevel(clipSpanSec, estimatedBytes, video?.size) : 'unknown'
  const estimatedLabel = estimatedBytes == null ? '' : formatClipSize(estimatedBytes)
  const halfFile =
    estimatedBytes != null && Number(video?.size) > 0 && estimatedBytes > Number(video.size) * 0.5

  const handleExport = async () => {
    if (!video?.id || !clipStart || !clipEnd || clipSpanSec <= 0 || exporting) return
    setExporting(true)
    setError('')
    try {
      const result = await exportVideoClip(video.id, {
        startSec: clipStart.time_sec,
        endSec: clipEnd.time_sec,
      })
      setExportResult(result)
      setConfirmingExport(false)
    } catch (err) {
      if (err?.code === 'insufficient_disk') {
        const need = formatClipSize(err.estimatedSize)
        const avail = formatClipSize(err.available)
        setError(
          need && avail
            ? zh(
                `磁盘剩余空间可能不够。预计需要 ${need}，当前可用 ${avail}。`,
                `Not enough free disk space. About ${need} is needed, ${avail} is free.`
              )
            : zh('磁盘剩余空间可能不够。', 'Not enough free disk space.')
        )
      } else if (err?.code === 'ffmpeg_not_found') {
        setError(zh('找不到 ffmpeg，无法导出。', 'ffmpeg was not found.'))
      } else {
        setError(err?.message || zh('导出片段失败', 'Failed to export clip'))
      }
    } finally {
      setExporting(false)
    }
  }

  const handleRevealExport = async () => {
    if (!exportResult?.path || revealing) return
    setRevealing(true)
    setError('')
    try {
      await revealVideoLocation({ path: exportResult.path, dirPath: exportResult.dir_path })
    } catch (err) {
      setError(err?.message || zh('打开所在位置失败', 'Failed to reveal file'))
    } finally {
      setRevealing(false)
    }
  }

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white shadow-xl">
        <div className="flex items-start justify-between border-b border-gray-200 px-4 py-3">
          <div className="min-w-0 pr-3">
            <h2 className="truncate text-lg font-semibold text-gray-900" title={title}>
              {zh('时间点标记', 'Timeline markers')}
            </h2>
            <p className="truncate text-sm text-gray-500" title={title}>
              {title}
            </p>
            <p className="mt-1 text-xs text-gray-400">
              {zh(
                '提示：用 MPV 播放时按 M 打点。回到这里点两个黄点，可以导出它们之间的片段。',
                'Tip: press M while playing in MPV to mark a time. Back here, select two markers to export the span between them.'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1 text-gray-500 hover:bg-gray-100"
            aria-label={zh('关闭', 'Close')}
          >
            <CloseIcon fontSize="small" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {items.length > 0 ? (
            <div className="space-y-3">
              <MarkerTimeline
                durationSec={durationSec}
                markers={items}
                selectedIds={selectedIds}
                clipStart={clipStart}
                clipEnd={clipEnd}
                onToggle={toggleClipEndpoint}
              />
              {clipStart && clipEnd ? (
                <div
                  className={`rounded-lg border p-3 text-sm ${
                    warningLevel === 'large'
                      ? 'border-red-200 bg-red-50 text-red-900'
                      : warningLevel === 'medium'
                        ? 'border-amber-200 bg-amber-50 text-amber-950'
                        : 'border-gray-200 bg-white text-gray-800'
                  }`}
                >
                  <div className="font-medium">
                    {formatPlaybackTime(clipStart.time_sec)} → {formatPlaybackTime(clipEnd.time_sec)}
                    <span className="ml-2 font-normal text-gray-600">
                      ({zh('约', 'about')} {formatPlaybackTime(clipSpanSec)})
                    </span>
                  </div>
                  {clipSpanSec <= 0 ? (
                    <p className="mt-1 text-xs">{zh('两个标记时间相同，无法导出。', 'The two markers share the same time.')}</p>
                  ) : (
                    <>
                      <p className="mt-1 text-xs leading-relaxed">
                        {estimatedLabel
                          ? zh(`大约 ${estimatedLabel}。`, `About ${estimatedLabel}.`)
                          : zh('无法估计大小，导出时间取决于原片。', 'Size cannot be estimated; export time depends on the source file.')}
                        {warningLevel === 'medium'
                          ? zh(
                              ' 文件较大，复制大约需要几十秒，请确认磁盘还有这么多空闲空间。',
                              ' This file is fairly large and may take a while to copy. Make sure there is enough free disk space.'
                            )
                          : ''}
                        {warningLevel === 'large'
                          ? zh(
                              halfFile
                                ? ' 占全片一半以上。复制会比较久，并占用同样大小的磁盘。'
                                : ' 复制会比较久，并占用同样大小的磁盘。',
                              halfFile
                                ? ' This is more than half the file. Copying will take a while and use about this much disk space.'
                                : ' Copying will take a while and use about this much disk space.'
                            )
                          : ''}
                      </p>
                      <p className="mt-1 text-xs text-gray-500">
                        {zh(
                          '直接复制原片，不重新编码。起点会对齐到前一个关键帧，开头可能略早几秒。',
                          'The clip is copied without re-encoding. The start snaps to the previous keyframe and may begin a few seconds early.'
                        )}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {confirmingExport ? (
                          <button
                            type="button"
                            onClick={handleExport}
                            disabled={exporting}
                            className="rounded-md bg-sky-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-60"
                          >
                            {exporting
                              ? zh('导出中…', 'Exporting...')
                              : warningLevel === 'large'
                                ? zh('仍要导出', 'Export anyway')
                                : zh('确认导出', 'Confirm export')}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setError('')
                              setExportResult(null)
                              setConfirmingExport(true)
                            }}
                            disabled={exporting}
                            className="rounded-md bg-sky-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-60"
                          >
                            {zh('导出', 'Export')}
                          </button>
                        )}
                        {confirmingExport ? (
                          <button
                            type="button"
                            onClick={() => setConfirmingExport(false)}
                            disabled={exporting}
                            className="rounded-md border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-60"
                          >
                            {zh('取消', 'Cancel')}
                          </button>
                        ) : null}
                      </div>
                    </>
                  )}
                </div>
              ) : selectedIds.length === 1 ? (
                <p className="text-xs text-gray-500">
                  {zh('再点一个黄点，导出两点之间。', 'Select one more marker to export the span between them.')}
                </p>
              ) : null}
              {exportResult?.path ? (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-950">
                  <div className="font-medium">{zh('已导出', 'Exported')}</div>
                  <p className="mt-1 break-all text-xs">{exportResult.path}</p>
                  <button
                    type="button"
                    onClick={handleRevealExport}
                    disabled={revealing}
                    className="mt-2 rounded-md border border-emerald-300 bg-white px-3 py-1.5 text-xs font-medium text-emerald-900 hover:bg-emerald-100 disabled:opacity-60"
                  >
                    {revealing ? zh('正在打开…', 'Opening...') : zh('打开所在位置', 'Show in folder')}
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          <form onSubmit={handleCreate} className="space-y-3 rounded-lg border border-gray-200 p-3">
            <div className="text-sm font-medium text-gray-800">{zh('添加标记', 'Add marker')}</div>
            <div className="flex flex-wrap gap-3">
              <label className="flex min-w-[8rem] flex-1 flex-col gap-1 text-xs text-gray-600">
                {zh('时间 (mm:ss)', 'Time (mm:ss)')}
                <input
                  type="text"
                  value={timeInput}
                  onChange={(e) => setTimeInput(e.target.value)}
                  placeholder="12:34"
                  className="rounded border border-gray-300 px-2 py-1.5 text-sm text-gray-900"
                />
              </label>
              <label className="flex min-w-[12rem] flex-[2] flex-col gap-1 text-xs text-gray-600">
                {zh('说明', 'Note')}
                <input
                  type="text"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder={zh('例如：精彩片段', 'e.g. highlight scene')}
                  className="rounded border border-gray-300 px-2 py-1.5 text-sm text-gray-900"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-sky-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-60"
            >
              {saving ? zh('保存中…', 'Saving...') : zh('添加', 'Add')}
            </button>
          </form>

          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          {loading ? <p className="text-sm text-gray-500">{zh('加载中…', 'Loading...')}</p> : null}

          <ul className="space-y-2">
            {items.map((marker) => (
              <li
                key={marker.id}
                className={`rounded-lg border bg-white px-3 py-2 shadow-sm ${
                  selectedIds.includes(marker.id) ? 'border-sky-400' : 'border-gray-200'
                }`}
              >
                {editingId === marker.id ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        value={editTimeInput}
                        onChange={(e) => setEditTimeInput(e.target.value)}
                        className="w-24 rounded border border-gray-300 px-2 py-1 text-sm"
                      />
                      <input
                        type="text"
                        value={editNoteInput}
                        onChange={(e) => setEditNoteInput(e.target.value)}
                        className="min-w-0 flex-1 rounded border border-gray-300 px-2 py-1 text-sm"
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => saveEdit(marker.id)}
                        disabled={saving}
                        className="rounded bg-sky-600 px-2 py-1 text-xs text-white hover:bg-sky-700 disabled:opacity-60"
                      >
                        {zh('保存', 'Save')}
                      </button>
                      <button
                        type="button"
                        onClick={cancelEdit}
                        className="rounded border border-gray-300 px-2 py-1 text-xs text-gray-700 hover:bg-gray-50"
                      >
                        {zh('取消', 'Cancel')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <span className="shrink-0 rounded bg-gray-100 px-2 py-0.5 font-mono text-xs font-semibold text-gray-800">
                      {formatPlaybackTime(marker.time_sec)}
                    </span>
                    <Tooltip title={marker.note}>
                      <span className="min-w-0 flex-1 truncate text-sm text-gray-800">
                        {marker.note}
                      </span>
                    </Tooltip>
                    <Tooltip title={zh('从此处播放', 'Play from here')}>
                      <IconButton
                        size="small"
                        onClick={() => onPlayAtTime?.(video, marker.time_sec)}
                        aria-label={zh('播放', 'Play')}
                      >
                        <PlayArrowIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title={zh('编辑', 'Edit')}>
                      <IconButton
                        size="small"
                        onClick={() => startEdit(marker)}
                        aria-label={zh('编辑', 'Edit')}
                      >
                        <EditOutlinedIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title={zh('删除', 'Delete')}>
                      <IconButton
                        size="small"
                        disabled={deletingId === marker.id}
                        onClick={() => handleDelete(marker.id)}
                        aria-label={zh('删除', 'Delete')}
                      >
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </div>
                )}
              </li>
            ))}
            {!loading && items.length === 0 ? (
              <li className="py-6 text-center text-sm text-gray-500">
                {zh('暂无时间点标记', 'No timeline markers yet')}
              </li>
            ) : null}
          </ul>
        </div>
      </div>
    </div>
  )
}
