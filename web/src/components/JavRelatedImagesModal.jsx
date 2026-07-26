import { useEffect, useMemo, useRef, useState } from 'react'
import CloseIcon from '@mui/icons-material/Close'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined'
import FolderOpenIcon from '@mui/icons-material/FolderOpen'
import ZoomInIcon from '@mui/icons-material/ZoomIn'
import { IconButton, Tooltip } from '@mui/material'
import {
  deleteJavImage,
  downloadJavImages,
  fetchJavImages,
  revealJavImagesFolder,
} from '@/api'
import { getJavDisplayTitle } from '@/utils/jav'
import { zh } from '@/utils/i18n'

function normalizeImageURLKey(raw) {
  try {
    const parsed = new URL(raw)
    return `${parsed.protocol}//${parsed.host.toLowerCase()}${parsed.pathname}`.replace(/\/+$/, '')
  } catch {
    return String(raw || '').trim().split('?')[0].toLowerCase()
  }
}

function parseImageURLs(text) {
  const parts = String(text || '')
    .split(/[\s,;]+/)
    .map((part) => part.trim())
    .filter(Boolean)
  const seen = new Set()
  const urls = []
  for (const part of parts) {
    const key = normalizeImageURLKey(part)
    if (!key || seen.has(key)) continue
    seen.add(key)
    urls.push(part)
  }
  return urls
}

function formatBytes(size) {
  const value = Number(size)
  if (!Number.isFinite(value) || value <= 0) {
    return zh('未知大小', 'Unknown size')
  }
  if (value >= 1024 * 1024) {
    return `${(value / (1024 * 1024)).toFixed(1)} MB`
  }
  if (value >= 1024) {
    return `${(value / 1024).toFixed(1)} KB`
  }
  return `${value} B`
}

export default function JavRelatedImagesModal({ item, onClose }) {
  const [items, setItems] = useState([])
  const [folderPath, setFolderPath] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [previewItem, setPreviewItem] = useState(null)
  const [deletingName, setDeletingName] = useState('')
  const [openingFolder, setOpeningFolder] = useState(false)
  const [downloadOpen, setDownloadOpen] = useState(false)
  const [downloadText, setDownloadText] = useState('')
  const [downloadReferer, setDownloadReferer] = useState('')
  const [downloading, setDownloading] = useState(false)
  const downloadingRef = useRef(false)
  const code = String(item?.code || '').trim()
  const open = Boolean(code)
  const parsedDownloadCount = useMemo(
    () => parseImageURLs(downloadText).length,
    [downloadText]
  )
  const title = useMemo(() => {
    const mainTitle = getJavDisplayTitle(item)
    return [code, mainTitle].filter(Boolean).join(' ')
  }, [item, code])
  const displayPath = useMemo(() => {
    if (folderPath) return folderPath
    if (!code) return ''
    return `data/jav/${code.toLowerCase()}/images/`
  }, [folderPath, code])

  const loadImages = async (cancelledRef) => {
    setLoading(true)
    setError('')
    try {
      const data = await fetchJavImages(code)
      if (cancelledRef?.cancelled) return
      setItems(data.items)
      if (data.path) setFolderPath(data.path)
    } catch (err) {
      console.error(zh('加载相关图片失败', 'Failed to load related images'), err)
      if (!cancelledRef?.cancelled) {
        setError(err?.message || zh('加载相关图片失败', 'Failed to load related images'))
      }
    } finally {
      if (!cancelledRef?.cancelled) setLoading(false)
    }
  }

  useEffect(() => {
    const cancelledRef = { cancelled: false }
    if (!open) return undefined

    setItems([])
    setFolderPath('')
    setPreviewItem(null)
    setDeletingName('')
    setDownloadOpen(false)
    setDownloadText('')
    setDownloadReferer('')
    setInfo('')
    setError('')
    void loadImages(cancelledRef)

    return () => {
      cancelledRef.cancelled = true
    }
  }, [open, code])

  if (!open) return null

  const handleOpenFolder = async () => {
    if (openingFolder) return
    setOpeningFolder(true)
    setError('')
    try {
      const path = await revealJavImagesFolder(code)
      if (path) setFolderPath(path)
    } catch (err) {
      console.error(zh('打开文件夹失败', 'Failed to open folder'), err)
      setError(err?.message || zh('打开文件夹失败', 'Failed to open folder'))
    } finally {
      setOpeningFolder(false)
    }
  }

  const handleDeleteImage = async (imageItem) => {
    if (!imageItem?.name || deletingName) return
    setDeletingName(imageItem.name)
    setError('')
    try {
      await deleteJavImage(code, imageItem.name)
      setItems((current) => current.filter((candidate) => candidate.name !== imageItem.name))
      setPreviewItem((current) => (current?.name === imageItem.name ? null : current))
    } catch (err) {
      console.error(zh('删除图片失败', 'Failed to delete image'), err)
      setError(err?.message || zh('删除图片失败', 'Failed to delete image'))
    } finally {
      setDeletingName('')
    }
  }

  const summarizeDownloadResult = (result) => {
    const downloaded = result?.downloaded?.length || 0
    const failed = result?.failed?.length || 0
    const parts = []
    if (downloaded > 0) {
      parts.push(zh(`成功 ${downloaded} 张`, `${downloaded} downloaded`))
    }
    if (failed > 0) {
      parts.push(zh(`失败 ${failed} 张`, `${failed} failed`))
    }
    return parts.join(zh('，', ', '))
  }

  const formatFailedDetails = (failed) => {
    if (!Array.isArray(failed) || failed.length === 0) return ''
    return failed
      .map((entry) => {
        const reason = entry?.error || zh('未知错误', 'Unknown error')
        const url = entry?.url || ''
        return url ? `${url}\n  ${reason}` : reason
      })
      .join('\n')
  }

  const runDownload = async (urls, { allowLarge = false } = {}) => {
    if (!urls.length) {
      setError(zh('请先粘贴至少一个图片链接', 'Paste at least one image URL first'))
      return null
    }
    setError('')
    setInfo('')
    try {
      return await downloadJavImages(code, urls, {
        allowLarge,
        referer: downloadReferer,
      })
    } catch (err) {
      console.error(zh('下载图片失败', 'Failed to download images'), err)
      setError(err?.message || zh('下载图片失败', 'Failed to download images'))
      return null
    }
  }

  const handleDownloadImages = async () => {
    if (downloadingRef.current) return
    downloadingRef.current = true
    setDownloading(true)
    try {
      const urls = parseImageURLs(downloadText)
      const firstResult = await runDownload(urls, { allowLarge: false })
      if (!firstResult) return

      let combined = firstResult
      if (firstResult.large?.length > 0) {
        const lines = firstResult.large.map((entry, index) => {
          const sizeText = formatBytes(entry.size)
          return `${index + 1}. ${entry.url}\n   ${sizeText}`
        })
        const confirmed = window.confirm(
          zh(
            `有 ${firstResult.large.length} 张图片超过 10MB：\n\n${lines.join('\n\n')}\n\n是否继续下载这些大图？`,
            `${firstResult.large.length} image(s) exceed 10MB:\n\n${lines.join('\n\n')}\n\nContinue downloading these large images?`
          )
        )
        if (confirmed) {
          const largeURLs = firstResult.large.map((entry) => entry.url).filter(Boolean)
          const secondResult = await runDownload(largeURLs, { allowLarge: true })
          if (secondResult) {
            combined = {
              downloaded: [...firstResult.downloaded, ...secondResult.downloaded],
              failed: [...firstResult.failed, ...secondResult.failed],
              large: secondResult.large,
            }
          }
        }
      }

      const summary = summarizeDownloadResult(combined)
      if (summary) setInfo(summary)
      const failedDetails = formatFailedDetails(combined.failed)
      if (failedDetails) {
        setError(failedDetails)
      }
      if ((combined.downloaded?.length || 0) > 0) {
        await loadImages({ cancelled: false })
      }
    } finally {
      downloadingRef.current = false
      setDownloading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 py-6">
      <div className="flex max-h-full w-full max-w-5xl flex-col rounded-lg bg-white shadow-xl">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-gray-900">
              {zh('相关图片', 'Related Images')}
            </h2>
            <div className="truncate text-xs text-gray-500" title={title}>
              {title}
            </div>
          </div>
          <div className="flex items-center gap-1">
            <Tooltip title={zh('链接下载', 'Download from URLs')}>
              <span>
                <IconButton
                  size="small"
                  onClick={() => setDownloadOpen((current) => !current)}
                  aria-label={zh('链接下载', 'Download from URLs')}
                  className={downloadOpen ? '!text-sky-700' : ''}
                >
                  <DownloadOutlinedIcon fontSize="inherit" />
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip title={zh('打开图片文件夹', 'Open image folder')}>
              <span>
                <IconButton
                  size="small"
                  onClick={handleOpenFolder}
                  disabled={openingFolder}
                  aria-label={zh('打开图片文件夹', 'Open image folder')}
                >
                  <FolderOpenIcon fontSize="inherit" />
                </IconButton>
              </span>
            </Tooltip>
            <IconButton
              size="small"
              onClick={onClose}
              aria-label={zh('关闭相关图片弹窗', 'Close related images modal')}
            >
              <CloseIcon fontSize="inherit" />
            </IconButton>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {downloadOpen ? (
            <div className="mb-4 rounded border border-sky-100 bg-sky-50/60 p-3">
              <div className="mb-2 text-sm font-medium text-gray-800">
                {zh('下载 / 批量下载相关图片', 'Download / batch download related images')}
              </div>
              <textarea
                value={downloadText}
                onChange={(event) => setDownloadText(event.target.value)}
                rows={4}
                placeholder={zh(
                  '每行一个图片链接，也支持空格、逗号分隔',
                  'One image URL per line, or separate with spaces/commas'
                )}
                className="w-full rounded border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 outline-none focus:border-sky-400"
              />
              <input
                type="text"
                value={downloadReferer}
                onChange={(event) => setDownloadReferer(event.target.value)}
                placeholder={zh(
                  '可选：来源页 Referer（留空则自动使用图片站点域名）',
                  'Optional referer (leave empty to use the image host automatically)'
                )}
                className="mt-2 w-full rounded border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 outline-none focus:border-sky-400"
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-gray-500">
                  {parsedDownloadCount > 0
                    ? zh(
                        `去重后 ${parsedDownloadCount} 个链接，将保存到当前番号的相关图片文件夹`,
                        `${parsedDownloadCount} unique URL(s) will save to this code’s related-images folder`
                      )
                    : zh(
                        '图片将保存到当前番号的相关图片文件夹',
                        'Images save to this code’s related-images folder'
                      )}
                </span>
                <button
                  type="button"
                  onClick={handleDownloadImages}
                  disabled={downloading}
                  className="rounded bg-sky-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {downloading ? zh('下载中...', 'Downloading...') : zh('开始下载', 'Start download')}
                </button>
              </div>
            </div>
          ) : null}

          {error ? (
            <div className="mb-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          ) : null}
          {info ? (
            <div className="mb-4 rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
              {info}
            </div>
          ) : null}

          {loading ? (
            <div className="flex min-h-48 items-center justify-center rounded border border-dashed border-gray-200 text-sm text-gray-500">
              {zh('加载中...', 'Loading...')}
            </div>
          ) : items.length === 0 ? (
            <div className="flex min-h-48 flex-col items-center justify-center gap-3 rounded border border-dashed border-gray-200 px-4 text-center text-sm text-gray-500">
              <p>
                {zh(
                  '暂无相关图片。可点击右上角文件夹图标手动添加，或使用链接下载。',
                  'No related images yet. Open the folder to add files manually, or download from URLs.'
                )}
              </p>
              {displayPath ? (
                <p className="break-all text-xs text-gray-400" title={displayPath}>
                  {displayPath}
                </p>
              ) : null}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((imageItem) => (
                <div
                  key={imageItem.name}
                  className="group overflow-hidden rounded border border-gray-200 bg-white hover:border-gray-300"
                >
                  <div className="relative aspect-video bg-gray-100">
                    <img
                      src={imageItem.url}
                      alt={imageItem.name}
                      loading="lazy"
                      className="h-full w-full object-contain"
                    />
                    <Tooltip title={zh('删除图片', 'Delete image')}>
                      <IconButton
                        size="small"
                        onClick={() => handleDeleteImage(imageItem)}
                        disabled={deletingName === imageItem.name}
                        aria-label={zh('删除图片', 'Delete image')}
                        className="!absolute !right-2 !top-2 !z-10 !bg-white/90 !text-red-600 !opacity-0 hover:!bg-white disabled:!opacity-50 group-hover:!opacity-100"
                      >
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <div className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition group-hover:bg-black/35 group-hover:opacity-100">
                      <Tooltip title={zh('放大图片', 'Enlarge image')}>
                        <IconButton
                          onClick={() => setPreviewItem(imageItem)}
                          aria-label={zh('放大图片', 'Enlarge image')}
                          className="!h-12 !w-12 !bg-white/90 !text-gray-900 hover:!bg-white"
                        >
                          <ZoomInIcon fontSize="medium" />
                        </IconButton>
                      </Tooltip>
                    </div>
                  </div>
                  <div className="truncate px-2 py-1 text-xs text-gray-600 group-hover:text-gray-900">
                    {imageItem.name}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      {previewItem ? (
        <ImagePreviewModal item={previewItem} onClose={() => setPreviewItem(null)} />
      ) : null}
    </div>
  )
}

function ImagePreviewModal({ item, onClose }) {
  const [scale, setScale] = useState(1)

  useEffect(() => {
    if (!item?.url) return undefined

    setScale(1)
    const previousOverflow = document.body.style.overflow
    const previousHtmlOverflow = document.documentElement.style.overflow
    const handleWheel = (event) => {
      event.preventDefault()
      event.stopPropagation()
      const direction = event.deltaY < 0 ? 1 : -1
      setScale((current) => Math.min(5, Math.max(0.5, current + direction * 0.2)))
    }

    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
    window.addEventListener('wheel', handleWheel, { passive: false, capture: true })

    return () => {
      document.body.style.overflow = previousOverflow
      document.documentElement.style.overflow = previousHtmlOverflow
      window.removeEventListener('wheel', handleWheel, true)
    }
  }, [item?.url])

  if (!item?.url) return null

  return (
    <div
      className="fixed inset-0 z-[1500] flex items-center justify-center bg-black/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={zh('图片预览', 'Image preview')}
    >
      <button
        type="button"
        className="absolute inset-0 cursor-default"
        aria-label={zh('关闭图片预览', 'Close image preview')}
        onClick={onClose}
      />
      <button
        type="button"
        onClick={onClose}
        className="absolute right-4 top-4 z-10 rounded bg-black/50 px-3 py-1 text-xl leading-none text-white hover:bg-black/70"
        aria-label={zh('关闭图片预览', 'Close image preview')}
      >
        ×
      </button>
      <img
        src={item.url}
        alt={item.name || zh('相关图片', 'Related image')}
        className="relative z-10 max-h-[92vh] max-w-[94vw] transform-gpu cursor-zoom-in object-contain shadow-2xl"
        style={{ transform: `scale(${scale})` }}
      />
    </div>
  )
}
