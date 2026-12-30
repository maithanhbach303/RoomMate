export function resolveNotificationTarget(notif) {
  if (!notif) return '/';
  const refType = notif.reference_type || '';
  const type = notif.type || '';
  const data = notif.data || {};

  if (refType === 'conversation' || type.startsWith('message_')) {
    return data.sender_id ? `/messages?partner=${data.sender_id}` : '/messages';
  }
  if (refType === 'appointment' || type.startsWith('appointment_')) {
    return data.role === 'landlord' ? '/landlord/appointments' : '/appointments';
  }
  if (refType === 'listing' || type.startsWith('listing_')) {
    return notif.reference_id ? `/listings/${notif.reference_id}` : '/landlord/listings';
  }
  if (refType === 'roommate_group' || type.startsWith('group_')) {
    return notif.reference_id ? `/roommate-groups/${notif.reference_id}` : '/roommate-groups';
  }
  if (refType === 'roommate' || type.startsWith('roommate_')) {
    if (type === 'roommate_accepted') return '/roommate-finder/connections';
    return '/roommate-finder/requests';
  }
  return '/';
}

export function getNotificationCategoryLabel(refType) {
  switch (refType) {
    case 'conversation':
      return 'Tin nhắn';
    case 'appointment':
      return 'Lịch hẹn';
    case 'listing':
      return 'Tin đăng';
    case 'roommate':
    case 'roommate_group':
      return 'Bạn ở cùng';
    default:
      return 'Hệ thống';
  }
}
