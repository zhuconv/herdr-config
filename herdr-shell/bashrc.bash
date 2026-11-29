# Herdr pane layer for bash on the servers.
#
# ~/.bashrc sources this only when HC_TERMINAL_ID is set (a herdr-core terminal),
# after it has set up PATH, nvm, HF_HOME and your tokens. An interactive pane then
# hands over to zsh with the same layer as the Mac (~/.config/herdr-shell/zdot),
# which inherits all of that environment: same keys, colors and prompt everywhere,
# at ~6 ms per keystroke. `bash -c` (agent launches, Herdr's checks) and non-TTY
# use stay in bash. Opt a single pane out with:  HERDR_SHELL=bash bash
# To turn everything off, delete the two "herdr-shell" blocks in ~/.bashrc.

[[ $- == *i* ]] || return 0
HERDR_SHELL_DIR=$HOME/.config/herdr-shell

# macOS sends LC_CTYPE=UTF-8 over ssh, a locale Linux lacks; a core started that way passes it on.
case ${LC_CTYPE-} in UTF-8|utf-8|UTF8|utf8) unset LC_CTYPE ;; esac

# Machine label in the prompt: Herdr's name for this machine. Every hc core calls itself by the
# Mac's name for it, so where this terminal's core runs (its socket is here) the label is the
# core's name. Elsewhere, e.g. an idev shell on a compute node, it is the host's own (c6xx-xxx).
HERDR_MACHINE=${HOSTNAME%%.*}
if [[ -S ${HC_TERMINAL_SOCKET-} ]]; then
  _hs_core=${XDG_STATE_HOME:-$HOME/.local/state}/herdr-core/${HC_TERMINAL_SOCKET##*/}
  _hs_core=${_hs_core%.sock}/core.json
  _hs_re='"name"[[:space:]]*:[[:space:]]*"([^"]+)"'
  if [[ -r $_hs_core ]]; then
    IFS= read -r -d '' _hs_json < "$_hs_core"
    [[ $_hs_json =~ $_hs_re ]] && HERDR_MACHINE=${BASH_REMATCH[1]}
  fi
  unset _hs_core _hs_json _hs_re
fi
export HERDR_MACHINE

if [[ ${HERDR_SHELL:-zsh} == zsh && -z ${BASH_EXECUTION_STRING-} && -t 0 && -t 1 ]] &&
   command -v zsh >/dev/null 2>&1 && [[ -r $HERDR_SHELL_DIR/zdot/.zshrc ]]; then
  export ZDOTDIR=$HERDR_SHELL_DIR/zdot
  # zsh reads no bash files: zdot/.zshrc defines your aliases again from this.
  HERDR_BASH_ALIASES=$(alias -p) && export HERDR_BASH_ALIASES
  exec zsh -i
fi

# Staying in bash (HERDR_SHELL=bash, or no zsh): same prompt, prefix history on ↑/↓,
# case-insensitive menu completion. Ctrl+R is readline's reverse search here.
HISTSIZE=100000
HISTFILESIZE=100000
shopt -s histappend cmdhist
if command -v starship >/dev/null 2>&1; then
  export STARSHIP_CONFIG=$HERDR_SHELL_DIR/starship.toml
  eval "$(starship init bash)"
  # As in zsh: the command on the line right below the context line (starship sets PS1
  # through $(…), which drops trailing newlines), and a pink underline cursor while you
  # edit one. This runs after starship_precmd, which has already read $?. PS0 (bash 4.4+)
  # gives programs the terminal's own cursor back.
  _hs_prompt_line() { PS1+=$'\n'; printf '\e[3 q\e]12;#ff79c6\a'; }
  PROMPT_COMMAND="${PROMPT_COMMAND:+$PROMPT_COMMAND; }_hs_prompt_line"
  PS0=$'\e[0 q\e]112\a'
fi
bind 'set completion-ignore-case on'
bind 'set show-all-if-ambiguous on'
bind 'set colored-stats on'
bind 'set mark-symlinked-directories on'
bind '"\e[A": history-search-backward'
bind '"\e[B": history-search-forward'
bind '"\eOA": history-search-backward'
bind '"\eOB": history-search-forward'
