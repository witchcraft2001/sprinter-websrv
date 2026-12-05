; Offline MAME transport fixture. Only the test floppy gets this DLL.
; The release EXE performs all filesystem operations through real Estex DSS.
; Responses are captured to a different file using an independent handle.
    org 0
    jp init
    jp fini
    jp caps
    jp ok
    jp ok
    jp ok
    jp send
    jp recv
    jp ok
    jp status
    rept 10
    jp ok
    endr
init:
    ld hl,result
    ld a,32
    ld c,11
    rst 16
    ret c
    ld (fh),a
ok: xor a
    ret
fini:
    ld a,(fh)
    ld c,18
    rst 16
    ret
caps:
    ld ix,#100
    ld de,#21
    jr ok
status:
    ld de,1
    jr ok
send:
    push ix
    ex de,hl
    push ix
    pop de
    ld c,20
    ld a,(fh)
    rst 16
    pop de
    ret c
    jr ok
recv:
    ld hl,(tablepos)
    ld c,(hl)
    inc hl
    ld b,(hl)
    inc hl
    ld a,b
    or c
    jr z,.done
    ld (tablepos),hl
    push bc
    ldir
    ld (tablepos),hl
    pop de
    ld ix,0
    jr ok
.done:
    ld de,0
    ld ix,0
    jr ok
fh: db 0
result: db "B:",92,"REPLIES.BIN",0
tablepos: dw requests
requests:
    include "requests.inc"
end_dll:
