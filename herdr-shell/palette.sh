printf 'ANSI 0-7  '; for i in 0 1 2 3 4 5 6 7; do printf '\033[48;5;%sm   \033[0m' $i; done; printf '   '; for i in 0 1 2 3 4 5 6 7; do printf '\033[38;5;%sm●\033[0m ' $i; done; echo
printf 'ANSI 8-15 '; for i in 8 9 10 11 12 13 14 15; do printf '\033[48;5;%sm   \033[0m' $i; done; printf '   '; for i in 8 9 10 11 12 13 14 15; do printf '\033[38;5;%sm●\033[0m ' $i; done; echo
printf 'styles    \033[1mbold\033[0m \033[2mdim\033[0m \033[3mitalic\033[0m \033[4munderline\033[0m \033[7mreverse\033[0m \033[38;2;255;121;198mtruecolor\033[0m  中文 ✓ ❯ …\n'
