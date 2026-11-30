#!/bin/bash

TARGET=$1
OUTPUT_DIR=$2

screen -S "main_${TARGET}" -m /bin/bash -c "AFL_AUTORESUME=1 afl-fuzz -x ./fuzz/dict -c ./build/fuzz.${TARGET}.cmplog -i ./examples -M main -o ${OUTPUT_DIR} ./build/fuzz.${TARGET} || read -n 1"

exec /bin/bash
