#!/bin/bash
# Temporary QA lab: run a lab with a clock that can be moved: the emulator, Postgres and node read it from one file. Never merged.
lib=$(ls /usr/lib/*/faketime/libfaketimeMT.so.1 | head -1) || exit 1
dir=/tmp/zoe-lab-clock; mkdir -p $dir && chmod 755 $dir; export LAB_CLOCK=$(mktemp $dir/c.XXXXXX); echo "+0" > $LAB_CLOCK; chmod 644 $LAB_CLOCK
env LD_PRELOAD=$lib FAKETIME_TIMESTAMP_FILE=$LAB_CLOCK FAKETIME_CACHE_DURATION=1 FAKETIME_DONT_FAKE_MONOTONIC=1 "$@"; x=$?; rm -f $LAB_CLOCK; exit $x
