"""Render account emails from Jinja2 templates: a subject, a plain-text part and an HTML part.

Each module keeps its own templates in its package's ``templates/`` folder and registers their
names when it is imported (``register_templates``); the kernel's shared layouts (``_base.html``,
``_button.html``) are available to all of them. A template name belongs to exactly one package:
registering it from a second one fails, so a clash stops the process at start-up.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from functools import lru_cache
from typing import Any

from jinja2 import (
    BaseLoader,
    ChoiceLoader,
    Environment,
    PackageLoader,
    StrictUndefined,
    select_autoescape,
)

KERNEL_PACKAGE = "aiplc_core.kernel.mail"

# Template name -> the package whose ``templates/`` folder holds it.
_owners: dict[str, str] = {}


@dataclass(frozen=True)
class RenderedEmail:
    subject: str
    text: str
    html: str


def register_templates(package: str, names: Iterable[str]) -> None:
    """Make ``names`` renderable from ``<package>/templates``. Idempotent for the same package."""
    for name in names:
        owner = _owners.get(name)
        if owner is not None and owner != package:
            raise RuntimeError(
                f"email template {name!r} is registered by both {owner} and {package}"
            )
    added = False
    for name in names:
        if name not in _owners:
            _owners[name] = package
            added = True
    if added:
        _environment.cache_clear()


def is_registered(name: str) -> bool:
    return name in _owners


@lru_cache(maxsize=1)
def _environment() -> Environment:
    packages = sorted({owner for owner in _owners.values() if owner != KERNEL_PACKAGE})
    loaders: list[BaseLoader] = [PackageLoader(package, "templates") for package in packages]
    loaders.append(PackageLoader(KERNEL_PACKAGE, "templates"))
    return Environment(
        loader=ChoiceLoader(loaders),
        autoescape=select_autoescape(["html"]),
        undefined=StrictUndefined,
        keep_trailing_newline=True,
    )


def render(template: str, context: dict[str, Any]) -> RenderedEmail:
    if not is_registered(template):
        raise ValueError(f"unknown email template {template!r}")
    env = _environment()
    name = str(template)
    subject = env.get_template(f"{name}.subject.txt").render(context)
    return RenderedEmail(
        subject=" ".join(subject.split()),
        text=env.get_template(f"{name}.txt").render(context),
        html=env.get_template(f"{name}.html").render(context),
    )
