"""The worker's broker: the path Taskiq loads resolves, and every job is registered."""

import importlib

from aiplc_worker.__main__ import BROKER


def test_broker_path_resolves_to_a_broker_with_the_email_job() -> None:
    module_name, attribute = BROKER.split(":")
    broker = getattr(importlib.import_module(module_name), attribute)
    assert broker.find_task("email.send") is not None
