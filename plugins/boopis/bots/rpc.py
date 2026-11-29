"""``plugin.boopis.bots.*``: what only boopis does for a teammate.

The rest is Hermes's own ``profiles.*`` and ``cron.manage``.

``bots.read``     every teammate's store: ``{root, bots: [{name, path, record, problem, archived, project,
                  project_problem}]}``
``bots.write``    ``{name, look?, settings?, approvals?}``: merge into the teammate's store, answer the whole record
``bots.guide``    ``{name}``: the hand-off skill (use of the kanban board) into the teammate's skills
``bots.toolsets`` ``{name, on?, off?}``: switch toolsets on and off, the same for its chats, workers and room turns
``bots.project``  ``{name, project}``: its project folder (``terminal.cwd``); ``null`` takes it away; a folder that is
                  not there is refused
``bots.inspect``  ``{name}``: what deleting it would remove, counted on disk
``bots.archive``  ``{name, paused_jobs?}``: Hermes's ``profile rename`` to ``archived--<name>``; notes paused jobs
``bots.restore``  ``{name}``: the way back; answers the routines to resume
``bots.delete``   ``{name, confirm}``: Hermes's ``profile delete``; ``confirm`` must be the name
``bots.interview`` ``{step, name, answers, want?}``: a new bot's interview, one side call of its own model: the next
                  choice card (``next``) or its description and instructions (``write``); ``{ok: false}`` falls back
``bots.main``     ``{mark?}``: the main bot's name, role, instructions and look (ADR-0066); with ``mark: true``
                  the profile ``boopis`` is marked the main bot and given its skill (the host, once it made it)

Neither ``bots.archive`` nor ``bots.delete`` takes the main bot.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping
from typing import Any

from ..errors import InvalidParamsError
from . import homes
from .cli import SubprocessCli
from .service import BotService

Handler = Callable[..., Any]
MAX_PAUSED = 200


def service() -> BotService:
    """The service over this gateway's Hermes. Tests replace it."""
    from ..hermes_api import hermes_home

    return BotService(homes.default_root(), SubprocessCli(hermes_home()))


def _name(params: Mapping[str, Any]) -> str:
    return homes.check_name(params.get("name"))


def bots_read(params: Mapping[str, Any], **_: Any) -> dict[str, Any]:
    return service().read_all()


def bots_write(params: Mapping[str, Any], **_: Any) -> dict[str, Any]:
    from ..hostops.channel import require_owner_grant

    settings = params.get("settings")
    if params.get("approvals") is not None:
        require_owner_grant(dict(params), "bots.write.approvals")
    if isinstance(settings, Mapping) and "cap" in settings:
        require_owner_grant(dict(params), "bots.write.cap")
    record = service().write(
        _name(params), params.get("look"), params.get("settings"), params.get("approvals"), params.get("display")
    )
    return {"record": record}


def bots_guide(params: Mapping[str, Any], **_: Any) -> dict[str, Any]:
    return service().guide(_name(params))


def bots_toolsets(params: Mapping[str, Any], **_: Any) -> dict[str, Any]:
    return service().toolsets(_name(params), params.get("on"), params.get("off"))


def bots_project(params: Mapping[str, Any], **_: Any) -> dict[str, Any]:
    if "project" not in params:
        raise InvalidParamsError("project is required (null takes the folder away)")
    return service().project(_name(params), params.get("project"))


def bots_inspect(params: Mapping[str, Any], **_: Any) -> dict[str, Any]:
    return service().inspect(_name(params))


def bots_archive(params: Mapping[str, Any], **_: Any) -> dict[str, Any]:
    paused = params.get("paused_jobs", [])
    if (
        not isinstance(paused, list)
        or len(paused) > MAX_PAUSED
        or not all(isinstance(j, str) and 0 < len(j) <= 128 for j in paused)
    ):  # pyright: ignore[reportUnknownVariableType, reportUnknownArgumentType]
        raise InvalidParamsError("paused_jobs is a list of job ids", data={"found": repr(paused)[:200]})
    return service().archive(_name(params), paused)  # pyright: ignore[reportUnknownArgumentType]


def bots_restore(params: Mapping[str, Any], **_: Any) -> dict[str, Any]:
    return service().restore(_name(params))


def bots_delete(params: Mapping[str, Any], **_: Any) -> dict[str, Any]:
    return service().delete(_name(params), params.get("confirm"))


def bots_main(params: Mapping[str, Any], **_: Any) -> dict[str, Any]:
    from . import main

    mark = params.get("mark", False)
    if not isinstance(mark, bool):
        raise InvalidParamsError("mark is true or false", data={"found": repr(mark)})
    return service().mark_main() if mark else main.describe()


def bots_interview(params: Mapping[str, Any], **_: Any) -> dict[str, Any]:
    from ..hermes_api import home_secret_scope
    from ..hooks import runtime
    from .interview import handle

    # called over the bot's own link: its scope, so the model's credentials are the bot's (outside every turn)
    with home_secret_scope():
        return handle(runtime().reviewer(), params)


HANDLERS: dict[str, Handler] = {
    "bots.read": bots_read,
    "bots.write": bots_write,
    "bots.guide": bots_guide,
    "bots.toolsets": bots_toolsets,
    "bots.project": bots_project,
    "bots.inspect": bots_inspect,
    "bots.archive": bots_archive,
    "bots.restore": bots_restore,
    "bots.delete": bots_delete,
    "bots.main": bots_main,
    "bots.interview": bots_interview,
}
