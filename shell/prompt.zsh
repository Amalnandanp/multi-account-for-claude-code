# Account Hub for Claude Code: shows the Git branch and the Claude account on each line of a VS Code terminal.
# Loaded by one line in your zsh setup file. Turn it off in Account Hub, Settings.
if [[ -o interactive && -n "$ACCOUNT_HUB_NAME" && -z "$_ahub_loaded" ]]; then
  _ahub_loaded=1
  autoload -Uz add-zsh-hook

  # The branch and the folder inside the project, read from .git without starting git.
  _ahub_git() {
    emulate -L zsh
    typeset -g _ahub_branch= _ahub_path=
    local d=$PWD g= line=
    while true; do
      if [[ -d $d/.git ]]; then
        g=$d/.git
        break
      elif [[ -f $d/.git ]]; then
        IFS= read -r line < $d/.git
        g=${line#gitdir: }
        [[ $g == /* ]] || g=$d/$g
        break
      fi
      [[ $d == / || $d != /* ]] && return 0
      d=${d:h}
    done
    [[ -f $g/HEAD ]] || return 0
    line=
    IFS= read -r line < $g/HEAD
    if [[ $line == 'ref: refs/heads/'* ]]; then
      _ahub_branch=${line#ref: refs/heads/}
      [[ $_ahub_branch == .invalid ]] && _ahub_branch=
    else
      _ahub_branch=${line[1,7]}
    fi
    _ahub_branch=${_ahub_branch//[[:cntrl:]]/}
    _ahub_path=${d:t}${PWD#$d}
    _ahub_path=${_ahub_path//[[:cntrl:]]/}
  }

  _ahub_prompt() {
    emulate -L zsh
    _ahub_git
    psvar[91]=$_ahub_path
    psvar[92]=$_ahub_branch
    # Only while this terminal still uses the account's folder.
    if [[ "${CLAUDE_CONFIG_DIR:--}" == "${ACCOUNT_HUB_DIR:--}" ]]; then
      psvar[93]=${ACCOUNT_HUB_NAME//[[:cntrl:]]/}
    else
      psvar[93]=
    fi
    [[ $PROMPT == *'%93v'* ]] && return 0

    local tag='%(93V.%F{141}[%93v]%f .)' stock='%n@%m %1~ %# ' lead= nl= end
    local shown=
    [[ "$PROMPT$RPROMPT" == *(vcs_info|git|branch|starship|p9k|posh)* || -n "$STARSHIP_SHELL$POSH_THEME" ]] && shown=1
    (( $+functions[p10k] )) && shown=1
    [[ -n $shown ]] || tag='%(92V.%F{green}(%92v%)%f .)'$tag

    # The Mac's own prompt: the folder inside the project, the branch and the account.
    if [[ -z $shown && $PROMPT == *"$stock"* ]]; then
      PROMPT=${PROMPT/"$stock"/"%(91V.%91v.%1~) $tag%# "}
      return 0
    fi
    # Any other prompt is kept: the account goes before its last sign, or at its start.
    for end in '%(!.#.$) ' '%(#.#.$) ' '%(!.#.%%) ' '%# ' '%% ' '$ '; do
      if [[ $PROMPT == *"$end" ]]; then
        lead=${PROMPT%"$end"}
        [[ -z $lead || $lead == *[[:space:]] ]] || lead+=' '
        PROMPT=$lead$tag$end
        return 0
      fi
    done
    lead=$PROMPT
    while [[ $lead == $'\n'* ]]; do
      lead=${lead#$'\n'}
      nl+=$'\n'
    done
    PROMPT=$nl$tag$lead
  }
  add-zsh-hook precmd _ahub_prompt
fi
