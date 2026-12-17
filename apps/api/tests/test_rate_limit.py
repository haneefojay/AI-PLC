from aiplc_api.rate_limit import SlidingWindowRateLimiter


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def test_allows_up_to_the_limit_then_reports_the_wait() -> None:
    clock = Clock()
    limiter = SlidingWindowRateLimiter(3, 60, clock=clock)
    assert [limiter.hit("a") for _ in range(3)] == [None, None, None]
    clock.now += 10
    assert limiter.hit("a") == 50


def test_window_slides() -> None:
    clock = Clock()
    limiter = SlidingWindowRateLimiter(1, 60, clock=clock)
    assert limiter.hit("a") is None
    clock.now += 60
    assert limiter.hit("a") is None


def test_keys_are_independent() -> None:
    limiter = SlidingWindowRateLimiter(1, 60, clock=Clock())
    assert limiter.hit("a") is None
    assert limiter.hit("b") is None
    assert limiter.hit("a") is not None


def test_idle_keys_are_evicted_when_full() -> None:
    clock = Clock()
    limiter = SlidingWindowRateLimiter(1, 60, clock=clock, max_keys=2)
    limiter.hit("a")
    limiter.hit("b")
    clock.now += 61
    limiter.hit("c")
    assert limiter.hit("a") is None  # "a" was evicted with "b" and starts afresh
