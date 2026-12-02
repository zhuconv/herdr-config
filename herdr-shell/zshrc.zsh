# Herdr pane layer for zsh: Warp-style prompt, completion, history and editing.
#
# ~/.zshrc sources this only when HC_TERMINAL_ID is set (a herdr-core
# terminal), so Warp, Kaku and Terminal.app keep your existing p10k setup.
# Uses plugins already on disk (Kaku's bundle); nothing is downloaded.
# To turn it off, delete the "herdr-shell" lines at the end of ~/.zshrc.
#
# Keys (same on every machine):
#   Tab            accept the gray suggestion (your Warp binding); else complete
#   → / End / ^E   accept the whole suggestion
#   ⌥→ / ^→        accept the next word of it
#   ↑ / ↓          history matching what you've typed
#   ^R             search history (Atuin when installed)
#   ⌥Enter         new line inside the command;  ^X^E  edit in $EDITOR
#   ⌘⌫ / ⌥⌫        delete to line start / previous word (Herdr sends ^U / ^W)

[[ -o interactive ]] || return 0

typeset -g HERDR_SHELL_DIR=${${(%):-%x}:A:h}

# ------------------------------------------------------------------ plugins
typeset -ga _hs_roots=(
  "$HOME/.local/share/herdr-shell/zsh"   # optional copies of your own
  "$HOME/.config/kaku/zsh/plugins"       # Kaku's bundle (already on this Mac)
  "/opt/homebrew/share"                  # Homebrew formulae
)
_hs_find() {  # _hs_find <relative path>  ->  $REPLY
  local root
  for root in $_hs_roots; do
    [[ -r $root/$1 ]] && { REPLY=$root/$1; return 0 }
  done
  return 1
}

# ------------------------------------------------------------------ history
HISTFILE=${HISTFILE:-$HOME/.zsh_history}
(( HISTSIZE < 100000 )) && HISTSIZE=100000
(( SAVEHIST < 100000 )) && SAVEHIST=100000
setopt EXTENDED_HISTORY SHARE_HISTORY HIST_IGNORE_DUPS HIST_FIND_NO_DUPS \
       HIST_IGNORE_SPACE HIST_REDUCE_BLANKS INTERACTIVE_COMMENTS
unsetopt FLOW_CONTROL            # frees ^S for forward history search

# ------------------------------------------------------------------ colors
# Same file colors as the Ubuntu servers (completion menus, GNU tools),
# and the matching BSD palette for macOS ls.
[[ -r $HERDR_SHELL_DIR/ls_colors.sh ]] && source $HERDR_SHELL_DIR/ls_colors.sh
export CLICOLOR=1 LSCOLORS=ExGxFxdaCxDaDahbadacec
[[ $OSTYPE == linux* ]] && ! (( $+aliases[ls] )) && alias ls='ls --color=auto'   # GNU ls
(( $+aliases[ll] ))   || alias ll='ls -alF'
(( $+aliases[la] ))   || alias la='ls -A'
(( $+aliases[l] ))    || alias l='ls -CF'
(( $+aliases[grep] )) || alias grep='grep --color=auto'

# ------------------------------------------------------------------ completion
_hs_find zsh-completions/src && fpath=($REPLY $fpath)
[[ -d $HOME/.bun ]] && fpath=($HOME/.bun $fpath)
autoload -Uz compinit
typeset -g _hs_zcd=${XDG_CACHE_HOME:-$HOME/.cache}/zsh/zcompdump-$ZSH_VERSION
[[ -d ${_hs_zcd:h} ]] || mkdir -p ${_hs_zcd:h}
typeset -ga _hs_fresh=( ${_hs_zcd}(N.mh-20) )
if (( $#_hs_fresh )); then
  compinit -C -d $_hs_zcd        # dump is fresh: skip the slow security scan
else
  compinit -i -d $_hs_zcd        # rebuild at most daily; never prompt
fi
zmodload -i zsh/complist
setopt AUTO_MENU COMPLETE_IN_WORD ALWAYS_TO_END
zstyle ':completion:*' menu select
zstyle ':completion:*' matcher-list 'm:{a-zA-Z}={A-Za-z}' 'r:|[._-]=* r:|=*' 'l:|=* r:|=*'
zstyle ':completion:*' list-colors ${(s.:.)LS_COLORS}
zstyle ':completion:*' group-name ''
zstyle ':completion:*:descriptions' format '%F{blue}%B%d%b%f'
zstyle ':completion:*:warnings' format '%F{red}no matches%f'
zstyle ':completion:*' squeeze-slashes true
zstyle ':completion:*' use-cache on
zstyle ':completion:*' cache-path ${XDG_CACHE_HOME:-$HOME/.cache}/zsh/compcache
bindkey -M menuselect '^[[Z' reverse-menu-complete      # Shift+Tab goes back

# ------------------------------------------------------------------ editing keys
bindkey -e
autoload -Uz up-line-or-beginning-search down-line-or-beginning-search edit-command-line
zle -N up-line-or-beginning-search
zle -N down-line-or-beginning-search
zle -N edit-command-line
bindkey '^[[A' up-line-or-beginning-search
bindkey '^[OA' up-line-or-beginning-search
bindkey '^[[B' down-line-or-beginning-search
bindkey '^[OB' down-line-or-beginning-search
bindkey '^[[H' beginning-of-line
bindkey '^[OH' beginning-of-line
bindkey '^[[F' end-of-line
bindkey '^[OF' end-of-line
bindkey '^[[3~' delete-char
bindkey '^[f' emacs-forward-word    # ⌥→ (Herdr sends ESC f): to the end of the word
bindkey '^[b' backward-word         # ⌥← (Herdr sends ESC b)
bindkey '^[[1;5C' emacs-forward-word # ^→
bindkey '^[[1;5D' backward-word     # ^←
bindkey '^[[1;3C' emacs-forward-word
bindkey '^[[1;3D' backward-word
bindkey '^U' backward-kill-line     # ⌘⌫: delete to line start (as in bash/Warp)
bindkey '^W' backward-kill-word     # ⌥⌫: delete one word
WORDCHARS=${WORDCHARS//[\/.=-]/}    # words stop at / . = -
bindkey '^[^M' self-insert-unmeta   # ⌥Enter: newline inside the command
bindkey '^X^E' edit-command-line

# ------------------------------------------------------------------ autosuggestions
if _hs_find zsh-autosuggestions/zsh-autosuggestions.zsh; then
  ZSH_AUTOSUGGEST_STRATEGY=(history completion)
  ZSH_AUTOSUGGEST_USE_ASYNC=1
  ZSH_AUTOSUGGEST_BUFFER_MAX_SIZE=80
  ZSH_AUTOSUGGEST_HIGHLIGHT_STYLE='fg=#6272a4'
  source $REPLY
  # Tab accepts a visible suggestion, otherwise completes. Kept out of the
  # plugin's widget wrapping so it can see the suggestion ($POSTDISPLAY).
  _hs_tab() {
    if [[ -n $POSTDISPLAY && $CURSOR -eq $#BUFFER ]]; then
      zle autosuggest-accept
    else
      zle expand-or-complete
    fi
  }
  zle -N _hs_tab
  ZSH_AUTOSUGGEST_IGNORE_WIDGETS+=(_hs_tab)
  bindkey '^I' _hs_tab
fi

# ------------------------------------------------------------------ Ctrl+R
# HERDR_ATUIN=0 keeps zsh's own search (zdot/.zshrc sets it where atuin's database is unsafe).
if [[ ${HERDR_ATUIN-} != 0 ]] && (( $+commands[atuin] )); then
  eval "$(atuin init zsh --disable-up-arrow)"
else
  bindkey '^R' history-incremental-pattern-search-backward
  bindkey '^S' history-incremental-pattern-search-forward
fi

# ------------------------------------------------------------------ prompt
# HERDR_STARSHIP_CONFIG replaces starship.toml (zdot/.zshrc sets it on TACC).
if (( $+commands[starship] )); then
  export STARSHIP_CONFIG=${HERDR_STARSHIP_CONFIG:-$HERDR_SHELL_DIR/starship.toml}
  eval "$(starship init zsh)"
  # The command goes on the line right below the prompt's context line, at the left edge
  # (the user, 2026-11-29: no blank line; rows are all one height, so a gap could only be
  # a whole line). The prompt can't end with that line break itself: zsh runs it in $(…),
  # which drops trailing newlines.
  PROMPT+=$'\n'
fi

# ------------------------------------------------------------------ cursor
# A pink underline (the theme's pink) while you edit a command; the terminal's own cursor
# again while a program runs. Not Warp's bar: Herdr draws a bar as tall as the row, so it
# would touch the context line just above. Herdr draws the shape and color a program asks
# for, but never blinks it, and draws an unfocused pane's cursor as a hollow box.
autoload -Uz add-zle-hook-widget add-zsh-hook
_hs_cursor_edit() { print -n '\e[3 q\e]12;#ff79c6\a' }
_hs_cursor_run()  { print -n '\e[0 q\e]112\a' }
add-zle-hook-widget line-init _hs_cursor_edit
add-zsh-hook preexec _hs_cursor_run

# ------------------------------------------------------------------ agent status
# Back at the prompt, no agent runs here, so say so: OSC 7501 state=clear, the record an agent
# sends as it exits. One that crashed or was killed never sends it, and a pane that shows this
# shell through hc attach (hcs) then kept its last status ("working" for good): its own program,
# the attach, never changed, so hc had nothing else to clear it by.
_hs_status_clear() { local s=$?; [[ -n $HC_TERMINAL_ID ]] && print -n '\e]7501;state=clear\a'; return $s }
add-zsh-hook precmd _hs_status_clear

# ------------------------------------------------------------------ syntax highlighting (last)
if _hs_find fast-syntax-highlighting/fast-syntax-highlighting.plugin.zsh; then
  FAST_WORK_DIR=XDG                 # keep its state out of Kaku's folder
  typeset -gA FAST_HIGHLIGHT_STYLES
  FAST_HIGHLIGHT_STYLES[comment]='fg=#6272a4'   # default is bold black: unreadable on Dracula
  source $REPLY
fi

unset _hs_roots _hs_fresh _hs_zcd REPLY
unfunction _hs_find
