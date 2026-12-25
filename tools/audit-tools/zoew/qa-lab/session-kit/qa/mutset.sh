# mutset.sh <src file> <test,…> <json file> [filter]
cd /tmp/claude-0/s/055719161725/scratchpad/pr510 && python3 ../qa/mut.py "$1" "$2" ${4:+"$4"} < "$3" 2>&1 | cut -c1-200
