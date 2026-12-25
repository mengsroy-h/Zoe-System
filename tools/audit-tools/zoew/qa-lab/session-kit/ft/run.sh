#!/bin/bash
# run a lab with a clock that can be moved: the emulator, Postgres and node read it from one file (Postgres runs as another user, so the file must be readable by all)
export PATH=/opt/node24/bin:$PATH SUPABASE_PG_BIN=/home/user/Zoe-System/supabase/node_modules/@embedded-postgres/linux-x64/native/bin
mkdir -p /tmp/zoe-lab-clock && chmod 755 /tmp/zoe-lab-clock; export LAB_CLOCK=$(mktemp /tmp/zoe-lab-clock/c.XXXXXX); echo "+0" > $LAB_CLOCK; chmod 644 $LAB_CLOCK
env LD_PRELOAD=/usr/lib/x86_64-linux-gnu/faketime/libfaketimeMT.so.1 FAKETIME_TIMESTAMP_FILE=$LAB_CLOCK FAKETIME_CACHE_DURATION=1 FAKETIME_DONT_FAKE_MONOTONIC=1 "$@"; x=$?; rm -f $LAB_CLOCK; exit $x
