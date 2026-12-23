from vulture.whitelist_utils import Whitelist

hermes = Whitelist()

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
hermes.system_prompt_section
hermes.recover_on_start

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

hermes.task_parameters
hermes.route_task
hermes.config_schema

hermes.shape
hermes.override_existing_default
hermes.token_env_key
hermes.default_token_env
hermes.remediation_hints
hermes.plugin_id
hermes.arguments
hermes.callback
hermes.hook_name
hermes.position

stdlib = Whitelist()
stdlib.http_open
stdlib.https_open
stdlib.max_redirections
stdlib.writable
stdlib.exc_text
stdlib.whitespace_split

