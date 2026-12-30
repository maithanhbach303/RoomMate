import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Edit3,
  Flag,
  MessageSquare,
  Star,
  Trash2,
  X
} from 'lucide-react';
import { apiCall } from '../../lib/api';
import { formatDate } from '../../lib/constants';
import ConfirmDialog from '../ConfirmDialog';
import RatingStars from './RatingStars';
import ReviewModal from './ReviewModal';

const REPORT_REASONS = [
  'Nội dung không phù hợp / xúc phạm',
  'Thông tin sai sự thật',
  'Spam hoặc quảng cáo',
  'Hình ảnh không liên quan',
  'Khác'
];

export default function ReviewSection({
  listingId,
  user,
  isLandlordOwner = false,
  onRequireLogin,
  onNotify
}) {
  const [stats, setStats] = useState({ total: 0, average: 0, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } });
  const [reviews, setReviews] = useState([]);
  const [eligibility, setEligibility] = useState({ can_review: false, has_reviewed: false, reason: '' });
  const [sort, setSort] = useState('newest');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Modal states
  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [editingReview, setEditingReview] = useState(null);
  const [deleteReviewTarget, setDeleteReviewTarget] = useState(null);
  const [deletingReview, setDeletingReview] = useState(false);

  // Reply states
  const [replyingReviewId, setReplyingReviewId] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [editingReplyMode, setEditingReplyMode] = useState(false);
  const [replyBusy, setReplyBusy] = useState(false);
  const [deleteReplyTarget, setDeleteReplyTarget] = useState(null);

  // Report modal
  const [reportTarget, setReportTarget] = useState(null);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportDesc, setReportDesc] = useState('');
  const [reportBusy, setReportBusy] = useState(false);

  // Image lightbox
  const [lightboxUrl, setLightboxUrl] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiCall(`/listings/${listingId}/reviews?sort=${sort}`);
      setStats(data.stats || { total: 0, average: 0, distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } });
      setReviews(data.reviews || []);
      setEligibility(data.eligibility || { can_review: false, has_reviewed: false, reason: '' });
    } catch (err) {
      setError(err.message || 'Không thể tải đánh giá.');
    } finally {
      setLoading(false);
    }
  }, [listingId, sort, user?.id]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleConfirmDeleteReview() {
    if (!deleteReviewTarget) return;
    setDeletingReview(true);
    try {
      await apiCall(`/reviews/${deleteReviewTarget.id}`, { method: 'DELETE' });
      onNotify?.('Đã xóa đánh giá của bạn.', 'success');
      setDeleteReviewTarget(null);
      await load();
    } catch (err) {
      onNotify?.(err.message || 'Không thể xóa đánh giá.', 'error');
    } finally {
      setDeletingReview(false);
    }
  }

  async function handleSaveReply(e, reviewId) {
    e.preventDefault();
    if (!replyText.trim()) return;
    setReplyBusy(true);
    try {
      await apiCall(`/reviews/${reviewId}/reply`, {
        method: editingReplyMode ? 'PATCH' : 'POST',
        body: JSON.stringify({ content: replyText.trim() })
      });
      onNotify?.(editingReplyMode ? 'Đã cập nhật phản hồi.' : 'Đã gửi phản hồi.', 'success');
      setReplyingReviewId(null);
      setReplyText('');
      setEditingReplyMode(false);
      await load();
    } catch (err) {
      onNotify?.(err.message || 'Không thể lưu phản hồi.', 'error');
    } finally {
      setReplyBusy(false);
    }
  }

  async function handleConfirmDeleteReply() {
    if (!deleteReplyTarget) return;
    try {
      await apiCall(`/reviews/${deleteReplyTarget.id}/reply`, { method: 'DELETE' });
      onNotify?.('Đã xóa phản hồi.', 'success');
      setDeleteReplyTarget(null);
      await load();
    } catch (err) {
      onNotify?.(err.message || 'Không thể xóa phản hồi.', 'error');
    }
  }

  async function handleSubmitReport(e) {
    e.preventDefault();
    if (!reportTarget) return;
    setReportBusy(true);
    try {
      await apiCall(`/reviews/${reportTarget.id}/report`, {
        method: 'POST',
        body: JSON.stringify({ reason: reportReason, description: reportDesc.trim() })
      });
      onNotify?.('Đã gửi báo cáo đánh giá. Cảm ơn bạn!', 'success');
      setReportTarget(null);
      setReportDesc('');
    } catch (err) {
      onNotify?.(err.message || 'Không thể gửi báo cáo.', 'error');
    } finally {
      setReportBusy(false);
    }
  }

  const myReview = reviews.find(r => r.is_owner) || null;

  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-slate-900">Đánh giá & nhận xét</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Chỉ người thuê đã hoàn thành xem phòng mới có thể gửi đánh giá.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isLandlordOwner && user && eligibility.can_review && (
            <button
              type="button"
              onClick={() => {
                setEditingReview(null);
                setReviewModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-bold text-white hover:bg-brand-700"
            >
              <Star size={14} fill="currentColor" /> Viết đánh giá
            </button>
          )}
          {!isLandlordOwner && user && myReview && (
            <button
              type="button"
              onClick={() => {
                setEditingReview(myReview);
                setReviewModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2 text-xs font-bold text-brand-700 hover:bg-brand-100"
            >
              <Edit3 size={14} /> Sửa đánh giá của bạn
            </button>
          )}
          <select
            value={sort}
            onChange={e => setSort(e.target.value)}
            aria-label="Sắp xếp đánh giá"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 outline-none focus:border-brand-500"
          >
            <option value="newest">Mới nhất</option>
            <option value="oldest">Cũ nhất</option>
            <option value="highest">Điểm cao nhất</option>
            <option value="lowest">Điểm thấp nhất</option>
          </select>
        </div>
      </div>

      {/* Summary & Distribution */}
      <div className="mt-5 grid gap-5 rounded-2xl border border-slate-100 bg-slate-50 p-5 sm:grid-cols-[180px_1fr]">
        <div className="flex flex-col items-center justify-center text-center sm:border-r sm:border-slate-200 sm:pr-5">
          <p className="text-4xl font-black text-slate-900">
            {stats.total > 0 ? stats.average.toFixed(1) : '—'}
          </p>
          <div className="mt-1">
            <RatingStars value={Math.round(stats.average)} readOnly size={16} />
          </div>
          <p className="mt-1.5 text-xs font-semibold text-slate-500">
            {stats.total} đánh giá
          </p>
        </div>

        <div className="space-y-1.5">
          {[5, 4, 3, 2, 1].map(star => {
            const count = stats.distribution?.[star] || 0;
            const pct = stats.total > 0 ? Math.round((count / stats.total) * 100) : 0;
            return (
              <div key={star} className="flex items-center gap-2.5 text-xs">
                <span className="w-8 shrink-0 font-bold text-slate-600">{star} ★</span>
                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-amber-400 transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="w-10 shrink-0 text-right font-semibold text-slate-500">
                  {count}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Eligibility hint for non-eligible tenants */}
      {!isLandlordOwner && user && !eligibility.can_review && !eligibility.has_reviewed && eligibility.reason === 'no_completed_appointment' && (
        <p className="mt-3 rounded-xl bg-amber-50 px-3.5 py-2 text-xs text-amber-800">
          Bạn chưa thể đánh giá phòng này. Hãy đặt lịch và hoàn thành buổi xem phòng với chủ trọ để mở khóa đánh giá.
        </p>
      )}

      {/* List */}
      <div className="mt-6 space-y-4">
        {loading ? (
          <div className="space-y-3">
            {[0, 1].map(i => (
              <div key={i} className="h-28 animate-pulse rounded-2xl bg-slate-100" />
            ))}
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center text-sm font-semibold text-rose-700">
            <AlertCircle className="mx-auto mb-1" size={22} />
            {error}
          </div>
        ) : reviews.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 py-12 text-center">
            <Star size={30} className="mx-auto text-slate-300" />
            <p className="mt-2 text-sm font-bold text-slate-700">Chưa có đánh giá nào</p>
            <p className="mt-1 text-xs text-slate-500">
              Hãy là người đầu tiên chia sẻ trải nghiệm sau khi xem phòng.
            </p>
          </div>
        ) : (
          reviews.map(review => (
            <article
              key={review.id}
              className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-600 text-sm font-black text-white">
                    {(review.reviewer_name || 'R').slice(0, 1).toUpperCase()}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-extrabold text-slate-900">
                        {review.reviewer_name}
                      </p>
                      {review.is_owner && (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-brand-700">
                          Của bạn
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2">
                      <RatingStars value={review.rating} readOnly size={14} />
                      <span className="text-[11px] text-slate-400">
                        {formatDate(review.created_at)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-1.5">
                  {review.is_owner && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingReview(review);
                          setReviewModalOpen(true);
                        }}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-brand-50 hover:text-brand-700"
                        title="Chỉnh sửa"
                      >
                        <Edit3 size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteReviewTarget(review)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="Xóa đánh giá"
                      >
                        <Trash2 size={14} />
                      </button>
                    </>
                  )}
                  {!review.is_owner && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!user) {
                          onRequireLogin?.();
                          return;
                        }
                        setReportTarget(review);
                        setReportReason(REPORT_REASONS[0]);
                        setReportDesc('');
                      }}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-amber-50 hover:text-amber-600"
                      title="Báo cáo đánh giá"
                    >
                      <Flag size={14} />
                    </button>
                  )}
                </div>
              </div>

              {review.content && (
                <p className="mt-3 whitespace-pre-line text-sm leading-6 text-slate-700">
                  {review.content}
                </p>
              )}

              {/* Attached images */}
              {Array.isArray(review.images) && review.images.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {review.images.map(img => (
                    <button
                      key={img.id || img.url}
                      type="button"
                      onClick={() => setLightboxUrl(img.url)}
                      className="h-20 w-20 overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
                    >
                      <img src={img.url} alt="" className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              )}

              {/* Landlord reply */}
              {review.reply && replyingReviewId !== review.id && (
                <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-extrabold text-brand-800">
                      Phản hồi từ {review.reply.landlord_name || 'Chủ trọ'}
                    </p>
                    {isLandlordOwner && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setReplyingReviewId(review.id);
                            setReplyText(review.reply.content);
                            setEditingReplyMode(true);
                          }}
                          className="rounded p-1 text-brand-700 hover:bg-white/70"
                          title="Sửa phản hồi"
                        >
                          <Edit3 size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteReplyTarget(review)}
                          className="rounded p-1 text-rose-600 hover:bg-white/70"
                          title="Xóa phản hồi"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    )}
                  </div>
                  <p className="mt-1 whitespace-pre-line text-xs leading-5 text-slate-700">
                    {review.reply.content}
                  </p>
                </div>
              )}

              {/* Landlord reply button / form */}
              {isLandlordOwner && !review.reply && replyingReviewId !== review.id && (
                <button
                  type="button"
                  onClick={() => {
                    setReplyingReviewId(review.id);
                    setReplyText('');
                    setEditingReplyMode(false);
                  }}
                  className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-brand-700 hover:underline"
                >
                  <MessageSquare size={13} /> Phản hồi đánh giá
                </button>
              )}

              {isLandlordOwner && replyingReviewId === review.id && (
                <form
                  onSubmit={e => handleSaveReply(e, review.id)}
                  className="mt-3 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3"
                >
                  <textarea
                    rows={2}
                    required
                    maxLength={1500}
                    value={replyText}
                    onChange={e => setReplyText(e.target.value)}
                    placeholder="Nhập phản hồi của bạn..."
                    className="input bg-white text-xs"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setReplyingReviewId(null);
                        setReplyText('');
                      }}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600"
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      disabled={replyBusy || !replyText.trim()}
                      className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                    >
                      {editingReplyMode ? 'Lưu phản hồi' : 'Gửi phản hồi'}
                    </button>
                  </div>
                </form>
              )}
            </article>
          ))
        )}
      </div>

      {/* Create/Edit Review Modal */}
      <ReviewModal
        open={reviewModalOpen}
        listingId={listingId}
        existingReview={editingReview}
        onClose={() => setReviewModalOpen(false)}
        onSaved={(_rev, isEdit) => {
          onNotify?.(isEdit ? 'Đã cập nhật đánh giá!' : 'Đã gửi đánh giá thành công!', 'success');
          load();
        }}
      />

      {/* Delete Review Confirm */}
      <ConfirmDialog
        open={Boolean(deleteReviewTarget)}
        title="Xóa đánh giá này?"
        description="Đánh giá và hình ảnh đính kèm sẽ bị xóa vĩnh viễn."
        confirmLabel="Xóa đánh giá"
        busy={deletingReview}
        onConfirm={handleConfirmDeleteReview}
        onCancel={() => !deletingReview && setDeleteReviewTarget(null)}
      />

      {/* Delete Reply Confirm */}
      <ConfirmDialog
        open={Boolean(deleteReplyTarget)}
        title="Xóa phản hồi này?"
        description="Phản hồi của bạn sẽ bị xóa khỏi đánh giá này."
        confirmLabel="Xóa phản hồi"
        onConfirm={handleConfirmDeleteReply}
        onCancel={() => setDeleteReplyTarget(null)}
      />

      {/* Report Modal */}
      {reportTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
          onMouseDown={e => {
            if (e.target === e.currentTarget) setReportTarget(null);
          }}
        >
          <form
            onSubmit={handleSubmitReport}
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl"
          >
            <h3 className="text-lg font-black text-slate-900">Báo cáo đánh giá</h3>
            <p className="mt-1 text-xs text-slate-500">
              Chọn lý do nếu đánh giá này vi phạm chính sách của RoomMate.
            </p>
            <select
              value={reportReason}
              onChange={e => setReportReason(e.target.value)}
              className="input mt-4"
            >
              {REPORT_REASONS.map(r => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
            <textarea
              rows={3}
              maxLength={1000}
              value={reportDesc}
              onChange={e => setReportDesc(e.target.value)}
              placeholder="Mô tả chi tiết thêm (tùy chọn)..."
              className="input mt-3"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={reportBusy}
                className="rounded-xl bg-amber-600 px-4 py-2 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                Gửi báo cáo
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4"
          onClick={() => setLightboxUrl('')}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl('')}
            className="absolute right-4 top-4 rounded-full bg-white/15 p-2 text-white"
            aria-label="Đóng"
          >
            <X size={24} />
          </button>
          <img src={lightboxUrl} alt="" className="max-h-[90vh] max-w-full rounded-2xl object-contain" />
        </div>
      )}
    </section>
  );
}
