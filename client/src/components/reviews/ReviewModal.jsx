import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, ImagePlus, Loader2, Trash2, X } from 'lucide-react';
import { apiCall, uploadImages } from '../../lib/api';
import { ALLOWED_IMAGE_TYPES } from '../../lib/constants';
import RatingStars from './RatingStars';

const MAX_REVIEW_IMAGES = 5;
const RATING_LABELS = {
  1: 'Rất tệ',
  2: 'Không hài lòng',
  3: 'Bình thường',
  4: 'Hài lòng',
  5: 'Rất tốt'
};

export default function ReviewModal({
  open,
  listingId,
  existingReview = null,
  onClose,
  onSaved
}) {
  const isEdit = Boolean(existingReview);
  const inputRef = useRef(null);
  const [rating, setRating] = useState(5);
  const [content, setContent] = useState('');
  const [images, setImages] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setRating(existingReview?.rating || 5);
    setContent(existingReview?.content || '');
    setImages(Array.isArray(existingReview?.images) ? existingReview.images : []);
    setError('');
  }, [open, existingReview]);

  if (!open) return null;

  async function handleAddFiles(fileList) {
    setError('');
    const files = Array.from(fileList || []);
    if (!files.length) return;

    const remaining = MAX_REVIEW_IMAGES - images.length;
    if (remaining <= 0) {
      setError(`Chỉ được đính kèm tối đa ${MAX_REVIEW_IMAGES} hình ảnh.`);
      return;
    }

    const accepted = [];
    for (const file of files) {
      const normalizedType = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
      if (!ALLOWED_IMAGE_TYPES.includes(normalizedType)) {
        setError('Chỉ hỗ trợ ảnh định dạng JPG, PNG hoặc WebP.');
        continue;
      }
      if (accepted.length >= remaining) break;
      accepted.push(file);
    }

    if (!accepted.length) return;
    setUploading(true);
    try {
      const data = await uploadImages(accepted);
      const uploaded = (data.images || []).map(img => ({
        id: img.id,
        url: img.url,
        ...(img.public_id ? { public_id: img.public_id } : {})
      }));
      setImages(prev => [...prev, ...uploaded].slice(0, MAX_REVIEW_IMAGES));
    } catch (err) {
      setError(err.message || 'Không thể tải ảnh lên.');
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (rating < 1 || rating > 5) {
      setError('Vui lòng chọn số sao từ 1 đến 5.');
      return;
    }

    setBusy(true);
    try {
      const payload = {
        rating,
        content: content.trim(),
        images: images.map(img => ({
          url: img.url,
          ...(img.public_id ? { public_id: img.public_id } : {})
        }))
      };

      const data = isEdit
        ? await apiCall(`/reviews/${existingReview.id}`, {
            method: 'PATCH',
            body: JSON.stringify(payload)
          })
        : await apiCall(`/listings/${listingId}/reviews`, {
            method: 'POST',
            body: JSON.stringify(payload)
          });

      onSaved?.(data.review, isEdit);
      onClose?.();
    } catch (err) {
      setError(err.message || 'Không thể gửi đánh giá.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
      onMouseDown={e => {
        if (e.target === e.currentTarget && !busy && !uploading) onClose?.();
      }}
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl sm:p-7">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-wider text-brand-600">
              Đánh giá phòng trọ
            </p>
            <h2 className="mt-1 text-xl font-black text-slate-900">
              {isEdit ? 'Chỉnh sửa đánh giá của bạn' : 'Viết đánh giá thực tế'}
            </h2>
          </div>
          <button
            type="button"
            disabled={busy || uploading}
            onClick={onClose}
            className="rounded-full p-2 text-slate-400 hover:bg-slate-100"
            aria-label="Đóng"
          >
            <X size={19} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          {/* Star selector */}
          <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4 text-center">
            <p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
              Chất lượng phòng trọ
            </p>
            <RatingStars value={rating} onChange={setRating} size={32} />
            <p className="mt-2 text-sm font-extrabold text-amber-600">
              {rating} sao — {RATING_LABELS[rating]}
            </p>
          </div>

          {/* Content */}
          <label className="block">
            <span className="mb-1.5 block text-sm font-bold text-slate-700">
              Nhận xét của bạn
            </span>
            <textarea
              rows={4}
              maxLength={2000}
              value={content}
              disabled={busy}
              onChange={e => setContent(e.target.value)}
              placeholder="Chia sẻ trải nghiệm thực tế về không gian phòng, ánh sáng, an ninh, chủ trọ..."
              className="input"
            />
          </label>

          {/* Images */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-bold text-slate-700">Hình ảnh thực tế</span>
              <span className="text-xs font-semibold text-slate-400">
                {images.length}/{MAX_REVIEW_IMAGES} ảnh
              </span>
            </div>

            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              className="hidden"
              onChange={e => {
                handleAddFiles(e.target.files);
                e.target.value = '';
              }}
            />

            <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
              {images.map((img, idx) => (
                <div
                  key={img.id || `${img.url}-${idx}`}
                  className="group relative aspect-square overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
                >
                  <img src={img.url} alt="" className="h-full w-full object-cover" />
                  <button
                    type="button"
                    disabled={busy || uploading}
                    onClick={() => setImages(prev => prev.filter((_, i) => i !== idx))}
                    className="absolute right-1 top-1 rounded-lg bg-slate-950/70 p-1 text-white opacity-90 hover:bg-rose-600"
                    aria-label="Xóa ảnh"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}

              {images.length < MAX_REVIEW_IMAGES && (
                <button
                  type="button"
                  disabled={busy || uploading}
                  onClick={() => inputRef.current?.click()}
                  className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 text-slate-500 transition hover:border-brand-500 hover:text-brand-700 disabled:opacity-50"
                >
                  {uploading ? (
                    <Loader2 size={18} className="animate-spin text-brand-600" />
                  ) : (
                    <ImagePlus size={18} />
                  )}
                  <span className="text-[10px] font-bold">
                    {uploading ? 'Đang tải...' : 'Thêm ảnh'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
              <AlertCircle size={15} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={busy || uploading}
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={busy || uploading}
              className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {busy && <Loader2 size={16} className="animate-spin" />}
              {isEdit ? 'Lưu thay đổi' : 'Gửi đánh giá'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
