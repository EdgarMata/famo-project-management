"""In-memory sliding-window login rate limiter suitable for single-process modular monolith.

Limitations (explicitly documented for future scaling):
- State is kept in-process in memory (not shared across multiple workers or restarts).
- Avoids global per-username lockout so third parties from another IP cannot permanently
  lock out a legitimate user's account.
"""

from collections import deque
from collections.abc import Callable
import math
import threading
import time


class LoginRateLimiter:
    """Thread-safe sliding-window limiter tracking failed login attempts by (ip, user) and ip."""

    def __init__(
        self,
        *,
        window_seconds: int = 300,
        max_account_attempts: int = 5,
        max_ip_attempts: int = 20,
        clock: Callable[[], float] | None = None,
    ) -> None:
        self._window_seconds = window_seconds
        self._max_account_attempts = max_account_attempts
        self._max_ip_attempts = max_ip_attempts
        self._clock = clock or time.monotonic
        self._lock = threading.Lock()
        self._account_failures: dict[tuple[str, str], deque[float]] = {}
        self._ip_failures: dict[str, deque[float]] = {}

    def _prune(self, bucket: deque[float], now: float) -> None:
        cutoff = now - self._window_seconds
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

    def check_retry_after(self, *, client_ip: str, username: str) -> int | None:
        """Return seconds until retry if either (ip, username) or ip limit is exceeded."""
        now = self._clock()
        account_key = (client_ip, username)

        with self._lock:
            retry_after = 0

            acc_bucket = self._account_failures.get(account_key)
            if acc_bucket is not None:
                self._prune(acc_bucket, now)
                if not acc_bucket:
                    self._account_failures.pop(account_key, None)
                elif len(acc_bucket) >= self._max_account_attempts:
                    remaining = self._window_seconds - (now - acc_bucket[0])
                    retry_after = max(retry_after, max(1, math.ceil(remaining)))

            ip_bucket = self._ip_failures.get(client_ip)
            if ip_bucket is not None:
                self._prune(ip_bucket, now)
                if not ip_bucket:
                    self._ip_failures.pop(client_ip, None)
                elif len(ip_bucket) >= self._max_ip_attempts:
                    remaining = self._window_seconds - (now - ip_bucket[0])
                    retry_after = max(retry_after, max(1, math.ceil(remaining)))

            return retry_after if retry_after > 0 else None

    def record_failure(self, *, client_ip: str, username: str) -> None:
        """Record a failed login attempt for both (ip, username) and ip buckets."""
        now = self._clock()
        account_key = (client_ip, username)

        with self._lock:
            acc_bucket = self._account_failures.setdefault(account_key, deque())
            self._prune(acc_bucket, now)
            acc_bucket.append(now)

            ip_bucket = self._ip_failures.setdefault(client_ip, deque())
            self._prune(ip_bucket, now)
            ip_bucket.append(now)

    def reset_account_failures(self, *, client_ip: str, username: str) -> None:
        """Clear (ip, username) failures after a successful authentication."""
        with self._lock:
            self._account_failures.pop((client_ip, username), None)
