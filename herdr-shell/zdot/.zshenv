# Herdr panes on a server: zsh started by ~/.config/herdr-shell/bashrc.bash after your
# ~/.bashrc already set up PATH, nvm, HF_HOME and tokens (zsh inherits all of it).
# Ubuntu's /etc/zsh/zshrc would run compinit a second time; the layer runs it once.
skip_global_compinit=1
