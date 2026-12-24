# Account Hub for Claude Code: shows the Git branch and the Claude account on each line of a VS Code terminal.
# Loaded by one line in your bash setup file. Turn it off in Account Hub, Settings.
if [[ $- == *i* && -n "$ACCOUNT_HUB_NAME" && -z "$_ahub_loaded" ]] && shopt -q promptvars; then
  _ahub_loaded=1

  # The branch, read from .git without starting git.
  _ahub_git() {
    _ahub_branch=
    local d=$PWD g= line=
    while true; do
      if [[ -d $d/.git ]]; then
        g=$d/.git
        break
      elif [[ -f $d/.git ]]; then
        IFS= read -r line < "$d/.git"
        g=${line#gitdir: }
        [[ $g == /* || $g == [A-Za-z]:* ]] || g=$d/$g
        break
      fi
      [[ -z $d || $d != /* ]] && return 0
      d=${d%/*}
    done
    [[ -f $g/HEAD ]] || return 0
    line=
    IFS= read -r line < "$g/HEAD"
    if [[ $line == 'ref: refs/heads/'* ]]; then
      _ahub_branch=${line#ref: refs/heads/}
      [[ $_ahub_branch == .invalid ]] && _ahub_branch=
    else
      _ahub_branch=${line:0:7}
    fi
    _ahub_branch=${_ahub_branch//[[:cntrl:]]/}
  }

  _ahub_prompt() {
    local status=$?
    _ahub_git
    # Only while this terminal still uses the account's folder.
    _ahub_account=
    [[ "${CLAUDE_CONFIG_DIR:--}" == "${ACCOUNT_HUB_DIR:--}" ]] && _ahub_account=${ACCOUNT_HUB_NAME//[[:cntrl:]]/}
    [[ $PS1 == *_ahub_account* ]] && return $status

    local tag='\[\e[38;5;141m\]${_ahub_account:+[$_ahub_account] }\[\e[0m\]' end='\$ ' lead= nl=
    if ! [[ "$PS1" == *git* || "$PS1" == *branch* || "$PS1" == *starship* || "$PS1" == *posh* || -n "$STARSHIP_SHELL$POSH_THEME" ]]; then
      tag='\[\e[32m\]${_ahub_branch:+($_ahub_branch) }\[\e[0m\]'$tag
    fi
    # Your prompt is kept: the account goes before its last sign, or at its start.
    [[ $PS1 == *"$end" ]] || end='$ '
    if [[ $PS1 == *"$end" ]]; then
      lead=${PS1%"$end"}
      [[ -z $lead || $lead == *[[:space:]] ]] || lead+=' '
      PS1=$lead$tag$end
    else
      lead=$PS1
      while [[ $lead == '\n'* || $lead == $'\n'* ]]; do
        if [[ $lead == $'\n'* ]]; then lead=${lead:1}; else lead=${lead:2}; fi
        nl+='\n'
      done
      PS1=$nl$tag$lead
    fi
    return $status
  }
  if [[ "$(declare -p PROMPT_COMMAND 2>/dev/null)" == 'declare -a'* ]]; then
    PROMPT_COMMAND+=(_ahub_prompt)
  else
    PROMPT_COMMAND="${PROMPT_COMMAND:+$PROMPT_COMMAND$'\n'}_ahub_prompt"
  fi
  # Once now: VS Code wraps the prompt after this file, before the first line.
  _ahub_prompt
fi
