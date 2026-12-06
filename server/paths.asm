; Validate every component before the first DSS call. diskpath is relative
; to the root. basename points into diskpath, basename8 into UTF-8 pathbuf.
path_to_dss:
    ld hl,pathbuf
    ld a,(hl)
    cp '/'
    jr nz,.bad
    inc hl
    ld a,(multi_drive)
    or a
    jr z,.relative
    ; A drive letter is part of the public path, never a global selection.
    ld a,(hl)
    and #df
    cp 'C'
    jr c,.bad
    cp 'G'
    jr nc,.bad
    ld (root),a
    inc hl
    ld a,(hl)
    cp ':'
    jr nz,.bad
    inc hl
    ld a,(hl)
    or a
    jr z,.relative
    cp '/'
    jr nz,.bad
    inc hl
    ld a,(hl)
    or a
    jr z,.bad
.relative:
    ld de,diskpath
    ld a,(hl)
    or a
    jr nz,.component
    ld (de),a
    ld (basename),de
    ret
.component:
    ; diskpath has a 16-byte guard for the final component.
    push hl,de
    ex de,hl
    ld de,diskpath+254
    or a
    sbc hl,de
    pop de,hl
    jr nc,.bad
    ld (basename),de
    ld (basename8),hl
    call component_to_dss
    ret c
    ld a,(hl)
    or a
    jr z,.term
    ld a,92
    ld (de),a
    inc de
    inc hl
    jr .component
.term:
    ld (de),a
    ex de,hl
    ld de,diskpath
    sbc hl,de
    jp check_path_length
.bad:
    scf
    ret

; HL=encoded DSS path length, without the root prefix.
check_path_length:
    push hl
    ld hl,root
    call strlen
    pop hl
    add hl,bc
    ld de,254
    or a
    ex de,hl
    sbc hl,de
    ret

; Convert exactly one UTF-8 8.3 component. HL stops at slash or NUL.
; DE stops after the component. Caller provides at least 13 output bytes.
component_to_dss:
    ld b,8
    ld c,0
.char:
    ld a,(hl)
    or a
    jr z,.boundary
    cp '/'
    jr z,.boundary
    inc hl
    cp '.'
    jr z,.dot
    bit 7,a
    jr nz,.unicode
    cp 33
    jr c,.bad
    push hl
    ld hl,illegal
.check:
    cp (hl)
    jr z,.reject
    push af
    ld a,(hl)
    or a
    jr z,.legal
    pop af
    inc hl
    jr .check
.legal:
    pop af
    pop hl
    jr .count
.reject:
    pop hl
.bad:
    scf
    ret
.unicode:
    dec hl
    call to_oem
    ret c
.count:
    push af
    ld a,b
    or a
    jr z,.too_long
    dec b
    inc c
    pop af
    call emit
    jr .char
.too_long:
    pop af
    jr .bad
.dot:
    ld a,c
    or a
    jr z,.bad
    bit 7,c
    jr nz,.bad
    ld c,128
    ld b,3
    ld a,'.'
    call emit
    jr .char
.boundary:
    ld a,c
    and 127
    jr z,.bad
    ret
to_oem:
    push bc,de,ix
    ld ix,cp_table
    ld c,128
.loop:
    ld a,(hl)
    cp (ix+0)
    jr nz,.next
    inc hl
    ld a,(hl)
    cp (ix+1)
    dec hl
    jr nz,.next
    ld a,(ix+2)
    or a
    jr z,.found
    inc hl
    inc hl
    cp (hl)
    dec hl
    dec hl
    jr nz,.next
    inc hl
.found:
    inc hl
    inc hl
    ld a,c
    or a
    jr .exit
.next:
    ld de,3
    add ix,de
    inc c
    jr nz,.loop
    scf
.exit:
    pop ix,de,bc
    ret
; A=CP866 byte, append UTF-8 to DE.
append_oem:
    bit 7,a
    jr z,emit
    sub 128
    push hl
    ld l,a
    ld h,0
    ld b,h
    ld c,l
    add hl,hl
    add hl,bc
    ld bc,cp_table
    add hl,bc
    ldi
    ldi
    ld a,(hl)
    or a
    pop hl
    ret z
emit:
    ld (de),a
    inc de
    ret
file_parent:
    ld hl,(basename)
    ld a,(hl)
    or a
    jr z,.empty
    ld de,diskpath
    or a
    sbc hl,de
    ret z
    ld hl,(basename)
    dec hl
    ld (hl),0
    ld hl,diskpath
    jp setcwd
.empty:
    ld a,E_FILE_NOT_FOUND
    scf
    ret
illegal: db 34,42,43,44,58,59,60,61,62,63,91,92,93,124,0
basename: dw 0
basename8: dw 0
    include "cp866.inc"
