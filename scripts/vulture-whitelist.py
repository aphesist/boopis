# Names that Hermes or the standard library call by name, which vulture cannot see (scripts/check-q1.mjs, L-code-10).
# Everything else vulture finds is in q1-red.json's vulture list until it is deleted.
from vulture.whitelist_utils import Whitelist

hermes = Whitelist()

# plugins/boopis/__init__.py HOOKS: Hermes calls hooks.<name> through ctx.register_hook
hermes.post_approval_response
hermes.pre_llm_call
hermes.kanban_task_completed
hermes.kanban_task_blocked
hermes.post_tool_call
hermes.post_api_request
hermes.post_auxiliary_call
hermes.on_session_start
hermes.on_session_end
hermes.on_session_finalize
# plugins/boopis/__init__.py: loaded with _lazy("hooks", name) for the prompt section and the recovery thread
hermes.system_prompt_section
hermes.recover_on_start

# plugins/boopis/compat/registry.py CALLBACKS: the Bridge methods served for each Hermes hook
hermes.on_session_open
hermes.on_session_reset
hermes.post_compaction
hermes.post_llm_call
hermes.on_human_input_request
hermes.mod_on_session_start
hermes.mod_on_session_finalize
hermes.mod_pre_llm_call
hermes.mod_post_llm_call
hermes.mod_pre_api_request
hermes.mod_pre_tool_call
hermes.mod_transform_tool_result

# the delegation provider (governance/delegation.py) and the secret source (hostsecrets/source.py) Hermes asks by name
hermes.task_parameters
hermes.route_task
hermes.config_schema

# hostsecrets/source.py: the SecretSource class attributes Hermes reads by name
hermes.shape
hermes.override_existing_default
hermes.token_env_key
hermes.default_token_env
hermes.remediation_hints
# hermes_api.py: the PluginCtx protocol's members and parameter names mirror Hermes's signatures, so they stay as written
hermes.plugin_id
hermes.arguments
hermes.callback
hermes.hook_name
hermes.position

stdlib = Whitelist()
# urllib's OpenerDirector calls <scheme>_open and reads max_redirections; io reads writable; logging and shlex read these fields
stdlib.http_open
stdlib.https_open
stdlib.max_redirections
stdlib.writable
stdlib.exc_text
stdlib.whitespace_split

