export const PROPERTY_TYPES = [
  'Phòng trọ',
  'Căn hộ mini',
  'Căn hộ',
  'Nhà nguyên căn',
  'Ký túc xá'
];

export const FURNISHED_OPTIONS = [
  'Có nội thất',
  'Nội thất cơ bản',
  'Không nội thất'
];

export const PAYMENT_CYCLES = [
  'Hàng tháng',
  'Mỗi 2 tháng',
  'Mỗi 3 tháng',
  'Mỗi 6 tháng',
  'Thỏa thuận'
];

export const AMENITY_OPTIONS = [
  'Wi-Fi',
  'Điều hòa',
  'Nóng lạnh',
  'Máy giặt',
  'Tủ lạnh',
  'Bếp nấu ăn',
  'Gác lửng',
  'Ban công',
  'Thang máy',
  'Bãi đỗ xe',
  'Camera an ninh',
  'Khóa vân tay',
  'Giờ giấc tự do',
  'Không chung chủ',
  'Cho nuôi thú cưng'
];

export const CONTACT_METHOD_OPTIONS = [
  { id: 'roommate', label: 'Nhắn tin trong RoomMate', desc: 'An toàn, lưu lịch sử trò chuyện ngay trên ứng dụng' },
  { id: 'phone', label: 'Số điện thoại trực tiếp', desc: 'Hiển thị số điện thoại cho người tìm trọ' },
  { id: 'zalo', label: 'Liên hệ qua Zalo', desc: 'Cho phép người thuê kết nối Zalo bằng số điện thoại' }
];

export const VIETNAM_PROVINCES = [
  'TP. Hồ Chí Minh',
  'Hà Nội',
  'Đà Nẵng',
  'Cần Thơ',
  'Hải Phòng',
  'Bình Dương',
  'Đồng Nai',
  'Khánh Hòa',
  'Thừa Thiên Huế',
  'Lâm Đồng',
  'Bà Rịa - Vũng Tàu',
  'Quảng Nam',
  'Nghệ An',
  'Thanh Hóa'
];

export const DISTRICTS_BY_PROVINCE = {
  'TP. Hồ Chí Minh': [
    'Bình Thạnh',
    'Gò Vấp',
    'Thủ Đức',
    'Quận 1',
    'Quận 3',
    'Quận 4',
    'Quận 5',
    'Quận 7',
    'Quận 8',
    'Quận 10',
    'Quận 11',
    'Quận 12',
    'Tân Bình',
    'Tân Phú',
    'Phú Nhuận',
    'Bình Tân',
    'Bình Chánh',
    'Nhà Bè'
  ],
  'Hà Nội': [
    'Cầu Giấy',
    'Đống Đa',
    'Hai Bà Trưng',
    'Ba Đình',
    'Hoàn Kiếm',
    'Thanh Xuân',
    'Hoàng Mai',
    'Nam Từ Liêm',
    'Bắc Từ Liêm',
    'Tây Hồ',
    'Long Biên',
    'Hà Đông'
  ],
  'Đà Nẵng': [
    'Hải Châu',
    'Thanh Khê',
    'Sơn Trà',
    'Ngũ Hành Sơn',
    'Liên Chiểu',
    'Cẩm Lệ'
  ]
};

export const LISTING_STATUS_META = {
  DRAFT: {
    label: 'Bản nháp',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
    dot: 'bg-slate-400'
  },
  PENDING: {
    label: 'Chờ duyệt',
    className: 'bg-amber-50 text-amber-700 border-amber-200',
    dot: 'bg-amber-500'
  },
  ACTIVE: {
    label: 'Đang hiển thị',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dot: 'bg-emerald-500'
  },
  REJECTED: {
    label: 'Bị từ chối',
    className: 'bg-rose-50 text-rose-700 border-rose-200',
    dot: 'bg-rose-500'
  },
  HIDDEN: {
    label: 'Đã ẩn',
    className: 'bg-slate-100 text-slate-600 border-slate-300',
    dot: 'bg-slate-500'
  },
  RENTED: {
    label: 'Đã cho thuê',
    className: 'bg-sky-50 text-sky-700 border-sky-200',
    dot: 'bg-sky-500'
  }
};

export const MAX_IMAGES_PER_LISTING = 10;
export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export const PROVINCES = VIETNAM_PROVINCES;

export function money(value) {
  const num = Number(value || 0);
  return `${new Intl.NumberFormat('vi-VN').format(num)}đ`;
}

export const formatVnd = money;

export function formatDate(value) {
  if (!value) return '—';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    }).format(new Date(value));
  } catch {
    return '—';
  }
}

export function buildFullAddress(listing) {
  if (!listing) return '';
  return [listing.address, listing.ward, listing.district, listing.province || listing.city]
    .map(v => (typeof v === 'string' ? v.trim() : ''))
    .filter(Boolean)
    .join(', ');
}
