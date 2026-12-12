import { useEffect, useMemo, useState } from 'react'
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'

import { fetchJavIdols, fetchJavSeries, createJavTag } from '@/api'
import { isUserJavTag } from '@/constants/jav'
import { zh } from '@/utils/i18n'

async function fetchAllJavSeries({ directoryIds = [] } = {}) {
  const pageSize = 200
  let offset = 0
  let total = Number.POSITIVE_INFINITY
  const items = []
  while (offset < total) {
    const resp = await fetchJavSeries({ limit: pageSize, offset, directoryIds })
    const batch = Array.isArray(resp?.items) ? resp.items : []
    total = Number.isFinite(resp?.total) ? resp.total : batch.length
    items.push(...batch)
    if (batch.length < pageSize) break
    offset += pageSize
  }
  return items
}

async function fetchAllJavIdols({ directoryIds = [] } = {}) {
  const pageSize = 200
  let offset = 0
  let total = Number.POSITIVE_INFINITY
  const items = []
  while (offset < total) {
    const resp = await fetchJavIdols({ limit: pageSize, offset, directoryIds })
    const batch = Array.isArray(resp?.items) ? resp.items : []
    total = Number.isFinite(resp?.total) ? resp.total : batch.length
    items.push(...batch)
    if (batch.length < pageSize) break
    offset += pageSize
  }
  return items
}

export default function JavMetadataEditModal({
  open,
  item,
  tags = [],
  directoryIds = [],
  metadataLanguage = 'ja',
  onClose,
  onSave,
  saving = false,
}) {
  const isEnglish = metadataLanguage === 'en'
  const [selectedTagIds, setSelectedTagIds] = useState([])
  const [tagSearch, setTagSearch] = useState('')
  const [selectedIdolIds, setSelectedIdolIds] = useState([])
  const [customIdolNames, setCustomIdolNames] = useState([])
  const [idolSearch, setIdolSearch] = useState('')
  const [selectedSeries, setSelectedSeries] = useState(null)
  const [seriesSearch, setSeriesSearch] = useState('')
  const [seriesPickerOpen, setSeriesPickerOpen] = useState(false)
  const [allSeries, setAllSeries] = useState([])
  const [allIdols, setAllIdols] = useState([])
  const [seriesLoading, setSeriesLoading] = useState(false)
  const [idolsLoading, setIdolsLoading] = useState(false)
  const [seriesError, setSeriesError] = useState('')
  const [idolsError, setIdolsError] = useState('')
  const [newTagName, setNewTagName] = useState('')
  const [newIdolName, setNewIdolName] = useState('')
  const [creatingTag, setCreatingTag] = useState(false)
  const [createTagError, setCreateTagError] = useState('')
  const [createIdolError, setCreateIdolError] = useState('')
  const [lockEdits, setLockEdits] = useState(true)
  const [isPhoto, setIsPhoto] = useState(false)

  const code = String(item?.code || '').trim()
  const preferredSeries = isEnglish ? item?.series_en : item?.series

  useEffect(() => {
    if (!open || !item) return
    const initialTags = Array.isArray(item.tags) ? item.tags.map((tag) => String(tag.id)) : []
    setSelectedTagIds(initialTags)
    setTagSearch('')
    const initialIdols = Array.isArray(item.idols) ? item.idols : []
    setSelectedIdolIds(
      initialIdols
        .map((idol) => Number(idol?.id))
        .filter((id) => Number.isFinite(id) && id > 0)
        .map(String)
    )
    setCustomIdolNames([])
    setIdolSearch('')
    setNewIdolName('')
    setCreateIdolError('')
    const series = preferredSeries
    const seriesId = Number(series?.id)
    setSelectedSeries(
      Number.isFinite(seriesId) && seriesId > 0
        ? { id: seriesId, name: String(series?.name || '').trim() || `#${seriesId}` }
        : null
    )
    setSeriesSearch('')
    setSeriesPickerOpen(false)
    setNewTagName('')
    setCreateTagError('')
    setLockEdits(true)
    setIsPhoto(Boolean(item.is_photo))
  }, [item, open, preferredSeries])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setSeriesLoading(true)
    setSeriesError('')
    fetchAllJavSeries({ directoryIds })
      .then((items) => {
        if (!cancelled) setAllSeries(items)
      })
      .catch((err) => {
        if (!cancelled) {
          setAllSeries([])
          setSeriesError(err.message || zh('加载系列失败', 'Failed to load series'))
        }
      })
      .finally(() => {
        if (!cancelled) setSeriesLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [directoryIds, open])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setIdolsLoading(true)
    setIdolsError('')
    fetchAllJavIdols({ directoryIds })
      .then((items) => {
        if (!cancelled) setAllIdols(items)
      })
      .catch((err) => {
        if (!cancelled) {
          setAllIdols([])
          setIdolsError(err.message || zh('加载演员失败', 'Failed to load performers'))
        }
      })
      .finally(() => {
        if (!cancelled) setIdolsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [directoryIds, open])

  const tagOptions = useMemo(() => {
    const list = Array.isArray(tags) ? [...tags] : []
    const selectedSet = new Set(selectedTagIds.map(String))
    return list.sort((a, b) => {
      const aSelected = selectedSet.has(String(a?.id))
      const bSelected = selectedSet.has(String(b?.id))
      if (aSelected !== bSelected) return aSelected ? -1 : 1
      return String(a?.name || '').localeCompare(String(b?.name || ''))
    })
  }, [tags, selectedTagIds])

  const filteredTags = useMemo(() => {
    const query = tagSearch.trim().toLowerCase()
    return tagOptions.filter((tag) => {
      if (!query) return true
      return String(tag?.name || '')
        .toLowerCase()
        .includes(query)
    })
  }, [tagOptions, tagSearch])

  const idolOptions = useMemo(() => {
    const list = Array.isArray(allIdols) ? [...allIdols] : []
    const selectedSet = new Set(selectedIdolIds.map(String))
    return list.sort((a, b) => {
      const aSelected = selectedSet.has(String(a?.id))
      const bSelected = selectedSet.has(String(b?.id))
      if (aSelected !== bSelected) return aSelected ? -1 : 1
      return String(a?.name || '').localeCompare(String(b?.name || ''))
    })
  }, [allIdols, selectedIdolIds])

  const filteredIdols = useMemo(() => {
    const query = idolSearch.trim().toLowerCase()
    return idolOptions.filter((idol) => {
      if (!query) return true
      return String(idol?.name || '')
        .toLowerCase()
        .includes(query)
    })
  }, [idolOptions, idolSearch])

  const selectedIdolLabels = useMemo(() => {
    const byId = new Map(idolOptions.map((idol) => [String(idol.id), idol.name]))
    const fromItem = Array.isArray(item?.idols)
      ? new Map(item.idols.map((idol) => [String(idol.id), idol.name]))
      : new Map()
    const labels = selectedIdolIds.map((id) => ({
      key: `id:${id}`,
      label: byId.get(id) || fromItem.get(id) || `#${id}`,
    }))
    for (const name of customIdolNames) {
      labels.push({ key: `name:${name}`, label: name })
    }
    return labels
  }, [customIdolNames, idolOptions, item?.idols, selectedIdolIds])

  const filteredSeries = useMemo(() => {
    const query = seriesSearch.trim().toLowerCase()
    return [...allSeries]
      .filter((series) => {
        if (!query) return true
        return String(series?.name || '')
          .toLowerCase()
          .includes(query)
      })
      .sort((a, b) => {
        const countA = Number.isFinite(a?.work_count) ? a.work_count : 0
        const countB = Number.isFinite(b?.work_count) ? b.work_count : 0
        if (countB !== countA) return countB - countA
        return String(a?.name || '').localeCompare(String(b?.name || ''))
      })
  }, [allSeries, seriesSearch])

  const initialTagIds = useMemo(() => {
    if (!item) return []
    return Array.isArray(item.tags) ? item.tags.map((tag) => String(tag.id)) : []
  }, [item])

  const initialIdolIds = useMemo(() => {
    if (!item) return []
    return Array.isArray(item.idols)
      ? item.idols
          .map((idol) => Number(idol?.id))
          .filter((id) => Number.isFinite(id) && id > 0)
          .map(String)
      : []
  }, [item])

  const initialSeriesKey = useMemo(() => {
    const id = Number(preferredSeries?.id)
    if (Number.isFinite(id) && id > 0) return `id:${id}`
    const name = String(preferredSeries?.name || '').trim()
    return name ? `name:${name}` : ''
  }, [preferredSeries])

  const selectedSeriesKey = useMemo(() => {
    if (!selectedSeries) return ''
    const id = Number(selectedSeries.id)
    if (Number.isFinite(id) && id > 0) return `id:${id}`
    const name = String(selectedSeries.name || '').trim()
    return name ? `name:${name}` : ''
  }, [selectedSeries])

  const dirty = useMemo(() => {
    if (isPhoto !== Boolean(item?.is_photo)) return true
    const tagSet = new Set(selectedTagIds)
    const initialTagSet = new Set(initialTagIds)
    if (tagSet.size !== initialTagSet.size) return true
    for (const id of tagSet) {
      if (!initialTagSet.has(id)) return true
    }
    const idolSet = new Set(selectedIdolIds)
    const initialIdolSet = new Set(initialIdolIds)
    if (idolSet.size !== initialIdolSet.size) return true
    for (const id of idolSet) {
      if (!initialIdolSet.has(id)) return true
    }
    if (customIdolNames.length > 0) return true
    return selectedSeriesKey !== initialSeriesKey
  }, [
    customIdolNames.length,
    initialIdolIds,
    initialSeriesKey,
    initialTagIds,
    isPhoto,
    item?.is_photo,
    selectedIdolIds,
    selectedSeriesKey,
    selectedTagIds,
  ])

  const toggleTag = (tagId) => {
    const key = String(tagId)
    setSelectedTagIds((prev) => {
      const set = new Set(prev)
      if (set.has(key)) set.delete(key)
      else set.add(key)
      return Array.from(set)
    })
  }

  const toggleIdol = (idolId) => {
    const key = String(idolId)
    setSelectedIdolIds((prev) => {
      const set = new Set(prev)
      if (set.has(key)) set.delete(key)
      else set.add(key)
      return Array.from(set)
    })
  }

  const handleCreateTag = async () => {
    const name = newTagName.trim()
    if (!name) return
    setCreatingTag(true)
    setCreateTagError('')
    try {
      const created = await createJavTag(name)
      if (created?.id) {
        setSelectedTagIds((prev) => [...new Set([...prev, String(created.id)])])
        setNewTagName('')
      }
    } catch (err) {
      setCreateTagError(err.message || zh('创建标签失败', 'Failed to create tag'))
    } finally {
      setCreatingTag(false)
    }
  }

  const handleAddCustomIdol = () => {
    const name = newIdolName.trim()
    if (!name) return
    setCreateIdolError('')
    const existsInLibrary = idolOptions.some(
      (idol) => String(idol?.name || '').trim().toLowerCase() === name.toLowerCase()
    )
    if (existsInLibrary) {
      setCreateIdolError(zh('该演员已在列表中，请直接勾选', 'Performer already in list; select it below'))
      return
    }
    if (customIdolNames.some((itemName) => itemName.toLowerCase() === name.toLowerCase())) {
      setCreateIdolError(zh('该演员已添加', 'Performer already added'))
      return
    }
    setCustomIdolNames((prev) => [...prev, name])
    setNewIdolName('')
  }

  const handleSave = () => {
    if (!item?.id) return
    const payload = {
      tag_ids: selectedTagIds.map((id) => Number(id)).filter((id) => id > 0),
      idol_ids: selectedIdolIds.map((id) => Number(id)).filter((id) => id > 0),
      idol_names: customIdolNames.map((name) => String(name).trim()).filter(Boolean),
      lock: lockEdits,
      is_photo: isPhoto,
    }
    const seriesId = Number(selectedSeries?.id)
    if (Number.isFinite(seriesId) && seriesId > 0) {
      payload.series_id = seriesId
    } else if (selectedSeries?.name) {
      payload.series_name = String(selectedSeries.name).trim()
    } else {
      payload.clear_series = true
    }
    onSave?.(item, payload)
  }

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-lg bg-white shadow-xl">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div>
            <h2 className="text-base font-semibold">{zh('编辑 JAV 信息', 'Edit JAV metadata')}</h2>
            {code ? <p className="text-xs text-gray-500">{code}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-gray-500 hover:bg-gray-100"
            aria-label={zh('关闭', 'Close')}
          >
            <CloseOutlinedIcon fontSize="small" />
          </button>
        </div>

        <div className="space-y-5 overflow-y-auto px-4 py-4">
          <p className="text-xs text-gray-500">
            {zh(
              '修改分类、演员与系列后默认锁定，后续从站点抓取或扫描不会覆盖这些字段。',
              'Edits are locked by default so future scrapes and scans will not overwrite these fields.'
            )}
          </p>

          <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-700">
            <input
              type="checkbox"
              checked={lockEdits}
              onChange={(e) => setLockEdits(e.target.checked)}
              className="rounded border-gray-300"
            />
            {zh('锁定，防止被抓取覆盖', 'Lock to prevent scrape overwrites')}
          </label>

          <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-700">
            <input
              type="checkbox"
              checked={isPhoto}
              onChange={(e) => setIsPhoto(e.target.checked)}
              className="rounded border-gray-300"
            />
            {zh('写真视频（在写真视图中显示）', 'Photo video (shown in Photo view)')}
          </label>

          <section className="space-y-2">
            <div className="text-sm font-semibold text-gray-800">{zh('系列', 'Series')}</div>
            {selectedSeries ? (
              <div className="flex flex-wrap gap-2">
                <span className="inline-flex max-w-full items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800">
                  <span className="truncate">{selectedSeries.name}</span>
                  <button
                    type="button"
                    onClick={() => setSelectedSeries(null)}
                    className="inline-flex h-4 w-4 items-center justify-center rounded-full hover:bg-emerald-100"
                    aria-label={zh('清除系列', 'Clear series')}
                  >
                    <CloseOutlinedIcon fontSize="inherit" />
                  </button>
                </span>
              </div>
            ) : (
              <p className="text-xs text-gray-400">{zh('未设置系列', 'No series')}</p>
            )}
            <input
              value={seriesSearch}
              onFocus={() => setSeriesPickerOpen(true)}
              onChange={(e) => {
                setSeriesSearch(e.target.value)
                setSeriesPickerOpen(true)
              }}
              className="w-full rounded border border-gray-200 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              placeholder={zh('搜索或输入新系列名', 'Search or type a series name')}
            />
            {seriesPickerOpen ? (
              <div className="max-h-40 overflow-y-auto rounded border border-gray-200 bg-white p-1 shadow-sm">
                {seriesSearch.trim() ? (
                  <button
                    type="button"
                    className="flex w-full rounded px-2 py-1.5 text-left text-sm text-blue-700 hover:bg-blue-50"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setSelectedSeries({ id: null, name: seriesSearch.trim() })
                      setSeriesPickerOpen(false)
                    }}
                  >
                    {zh(`使用新系列「${seriesSearch.trim()}」`, `Use new series "${seriesSearch.trim()}"`)}
                  </button>
                ) : null}
                {seriesLoading ? (
                  <div className="px-2 py-2 text-sm text-gray-500">{zh('加载中…', 'Loading...')}</div>
                ) : seriesError ? (
                  <div className="px-2 py-2 text-sm text-red-600">{seriesError}</div>
                ) : filteredSeries.length > 0 ? (
                  filteredSeries.slice(0, 40).map((series) => (
                    <button
                      key={series.id}
                      type="button"
                      className="flex w-full rounded px-2 py-1.5 text-left text-sm hover:bg-gray-50"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setSelectedSeries({ id: series.id, name: series.name })
                        setSeriesSearch('')
                        setSeriesPickerOpen(false)
                      }}
                    >
                      <span className="truncate">{series.name}</span>
                    </button>
                  ))
                ) : (
                  <div className="px-2 py-2 text-sm text-gray-500">
                    {zh('没有匹配系列', 'No matching series')}
                  </div>
                )}
              </div>
            ) : null}
          </section>

          <section className="space-y-2">
            <div className="text-sm font-semibold text-gray-800">{zh('演员', 'Performers')}</div>
            {selectedIdolLabels.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {selectedIdolLabels.map(({ key, label }) => (
                  <span
                    key={key}
                    className="inline-flex max-w-full items-center gap-1 rounded-full bg-violet-50 px-2.5 py-1 text-xs font-medium text-violet-800"
                  >
                    <span className="truncate">{label}</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (key.startsWith('id:')) {
                          const id = key.slice(3)
                          setSelectedIdolIds((prev) => prev.filter((itemId) => itemId !== id))
                        } else {
                          const name = key.slice(5)
                          setCustomIdolNames((prev) => prev.filter((itemName) => itemName !== name))
                        }
                      }}
                      className="inline-flex h-4 w-4 items-center justify-center rounded-full hover:bg-violet-100"
                      aria-label={zh('移除演员', 'Remove performer')}
                    >
                      <CloseOutlinedIcon fontSize="inherit" />
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-gray-400">{zh('未设置演员', 'No performers')}</p>
            )}
            <input
              value={idolSearch}
              onChange={(e) => setIdolSearch(e.target.value)}
              className="w-full rounded border border-gray-200 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              placeholder={zh('搜索演员', 'Search performers')}
            />
            <div className="max-h-40 space-y-1 overflow-y-auto rounded border p-2">
              {idolsLoading ? (
                <div className="px-2 py-2 text-sm text-gray-500">{zh('加载中…', 'Loading...')}</div>
              ) : idolsError ? (
                <div className="px-2 py-2 text-sm text-red-600">{idolsError}</div>
              ) : filteredIdols.length > 0 ? (
                filteredIdols.slice(0, 60).map((idol) => {
                  const checked = selectedIdolIds.includes(String(idol.id))
                  return (
                    <label
                      key={idol.id}
                      className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-gray-50"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleIdol(idol.id)}
                      />
                      <span className="text-sm text-gray-800">{idol.name}</span>
                    </label>
                  )
                })
              ) : (
                <div className="px-2 py-2 text-sm text-gray-500">
                  {zh('没有匹配演员', 'No matching performers')}
                </div>
              )}
            </div>
            <div className="flex gap-2">
              <input
                value={newIdolName}
                onChange={(e) => setNewIdolName(e.target.value)}
                className="min-w-0 flex-1 rounded border border-gray-200 px-3 py-1.5 text-sm"
                placeholder={zh('新建演员', 'New performer')}
              />
              <button
                type="button"
                onClick={handleAddCustomIdol}
                disabled={!newIdolName.trim()}
                className="shrink-0 rounded border px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-50"
              >
                {zh('添加', 'Add')}
              </button>
            </div>
            {createIdolError ? <p className="text-xs text-red-600">{createIdolError}</p> : null}
          </section>

          <section className="space-y-2">
            <div className="text-sm font-semibold text-gray-800">
              {zh('分类 / 标签', 'Categories / tags')}
            </div>
            <input
              value={tagSearch}
              onChange={(e) => setTagSearch(e.target.value)}
              className="w-full rounded border border-gray-200 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              placeholder={zh('搜索标签', 'Search tags')}
            />
            <div className="max-h-48 space-y-1 overflow-y-auto rounded border p-2">
              {filteredTags.map((tag) => {
                const checked = selectedTagIds.includes(String(tag.id))
                const isUser = isUserJavTag(tag)
                return (
                  <label
                    key={tag.id}
                    className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-gray-50"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleTag(tag.id)}
                    />
                    <span className="text-sm text-gray-800">{tag.name}</span>
                    <span
                      className={`ml-auto text-[10px] ${isUser ? 'text-emerald-600' : 'text-orange-600'}`}
                    >
                      {isUser ? zh('我的', 'Mine') : zh('站点', 'Site')}
                    </span>
                  </label>
                )
              })}
            </div>
            <div className="flex gap-2">
              <input
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                className="min-w-0 flex-1 rounded border border-gray-200 px-3 py-1.5 text-sm"
                placeholder={zh('新建标签', 'New tag')}
              />
              <button
                type="button"
                onClick={handleCreateTag}
                disabled={creatingTag || !newTagName.trim()}
                className="shrink-0 rounded border px-3 py-1.5 text-sm hover:bg-gray-50 disabled:opacity-50"
              >
                {zh('添加', 'Add')}
              </button>
            </div>
            {createTagError ? <p className="text-xs text-red-600">{createTagError}</p> : null}
          </section>
        </div>

        <div className="flex justify-end gap-2 border-t px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded border px-3 py-1.5 text-sm hover:bg-gray-50"
          >
            {zh('取消', 'Cancel')}
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || !dirty}
            className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? zh('保存中…', 'Saving...') : zh('保存', 'Save')}
          </button>
        </div>
      </div>
    </div>
  )
}
