/**
 * Multi-tab / multi-device online presence tracker.
 * Maps userId -> Set<socketId> so closing one tab keeps the user online
 * until their last active socket disconnects.
 */
export function createPresenceTracker() {
  const userSockets = new Map();

  return {
    connect(userId, socketId) {
      if (!userId || !socketId) return false;
      let set = userSockets.get(userId);
      const wasOffline = !set || set.size === 0;
      if (!set) {
        set = new Set();
        userSockets.set(userId, set);
      }
      set.add(socketId);
      return wasOffline; // true when user transitions offline -> online
    },

    disconnect(userId, socketId) {
      if (!userId || !socketId) return false;
      const set = userSockets.get(userId);
      if (!set) return false;
      set.delete(socketId);
      if (set.size === 0) {
        userSockets.delete(userId);
        return true; // true when user transitions online -> offline
      }
      return false;
    },

    isOnline(userId) {
      const set = userSockets.get(userId);
      return Boolean(set && set.size > 0);
    },

    getOnlineCount(userId) {
      return userSockets.get(userId)?.size || 0;
    },

    getOnlineUserIds() {
      return [...userSockets.keys()];
    },

    filterOnline(userIds = []) {
      return userIds.filter(id => this.isOnline(id));
    }
  };
}

/**
 * Simple in-memory sliding-window rate limiter keyed by userId.
 */
export function createRateLimiter({ maxEvents = 20, windowMs = 10_000 } = {}) {
  const buckets = new Map();

  return {
    allow(key) {
      const now = Date.now();
      const cutoff = now - windowMs;
      let timestamps = buckets.get(key);
      if (!timestamps) {
        timestamps = [];
        buckets.set(key, timestamps);
      }
      while (timestamps.length > 0 && timestamps[0] <= cutoff) {
        timestamps.shift();
      }
      if (timestamps.length >= maxEvents) {
        return false;
      }
      timestamps.push(now);
      return true;
    },

    cleanup(key) {
      buckets.delete(key);
    }
  };
}
