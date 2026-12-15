"""Feedforward (``docs/specs/feedforward.md``, ADR-0064): the agent reads a draft before it is sent.

- ``read``: ``feedforward.read``, one model call per typing pause, revisions, the bounds, the cache, fail quiet;
- ``route``: the reader, the cheapest fast model of the answering provider, through its own auxiliary task;
- ``usage``: each read's tokens in the session's ledger or the profile's aside ledger;
- ``commit``: ``feedforward.commit`` and the ``<boopis-readings>`` block ``pre_llm_call`` gives the next turn;
- ``data``: ``feedforward.json`` (the numbers) and ``reader.md`` (the fixed prompt);
- ``rpc``: the two methods.
"""
