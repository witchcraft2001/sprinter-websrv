strlen:
    ld bc,0
.loop:
    ld a,(hl)
    or a
    ret z
    inc hl
    inc bc
    jr .loop
copyz:
    ld a,(hl)
    ldi
    or a
    jr nz,copyz
    ret
lower:
    cp 'A'
    ret c
    cp 'Z'+1
    ret nc
    add a,32
    ret
; HL=prefix, DE=text; advance both on match, carry on mismatch.
iprefix:
    ld a,(hl)
    or a
    ret z
    call lower
    ld b,a
    ld a,(de)
    call lower
    cp b
    jr nz,.bad
    inc hl
    inc de
    jr iprefix
.bad: scf
    ret
samei:
    call iprefix
    jr c,.no
    ld a,(de)
    or a
    ret
.no: ld a,1
    or a
    ret
; DE:HL unsigned -> ASCIIZ decimal at numbuf (HL on return).
decimal:
    ld ix,numbuf+10
    ld (ix+0),0
.next:
    xor a
    ld b,32
.bits:
    add hl,hl
    rl e
    rl d
    rla
    cp 10
    jr c,.skip
    sub 10
    inc l
.skip:
    djnz .bits
    add a,'0'
    dec ix
    ld (ix+0),a
    ld a,d
    or e
    or h
    or l
    jr nz,.next
    push ix
    pop hl
    ret
; Checked unsigned decimal, non-empty, all bytes must be digits. DE:HL out.
parse_num:
    xor a
    ld (numoverflow),a
    push hl
    pop ix
    ld de,0
    ld hl,0
    ld a,(ix+0)
    or a
    jr z,.bad
.loop:
    ld a,(ix+0)
    or a
    ret z
    sub '0'
    cp 10
    jr nc,.bad
    ld (digit),a
    add hl,hl
    rl e
    rl d
    jr c,.overflow32
    push de,hl
    add hl,hl
    rl e
    rl d
    jr c,.overflow
    add hl,hl
    rl e
    rl d
    jr c,.overflow
    pop bc
    add hl,bc
    ex de,hl
    pop bc
    adc hl,bc
    ex de,hl
    jr c,.overflow32
    ld a,(digit)
    add a,l
    ld l,a
    jr nc,.next
    inc h
    jr nz,.next
    inc de
    ld a,d
    or e
    jr z,.overflow32
.next:
    inc ix
    jr .loop
.overflow:
    pop bc,bc
.overflow32:
    ld a,1
    ld (numoverflow),a
.bad:
    scf
    ret
; Tokenize the DSS counted command copy in place.
token:
    ld hl,(argptr)
.ws:
    ld a,(hl)
    cp ' '
    jr nz,.begin
    inc hl
    jr .ws
.begin:
    or a
    jr z,.none
    push hl
.scan:
    ld a,(hl)
    or a
    jr z,.save
    inc hl
    cp ' '
    jr nz,.scan
    dec hl
    ld (hl),0
    inc hl
.save:
    ld (argptr),hl
    pop hl
    or a
    ret
.none:
    scf
    ret
parse_cli:
    call token
    jr nc,.word
    or a
    ret
.word:
    ld ix,options
    ex de,hl
.opt:
    ld l,(ix+0)
    ld h,(ix+1)
    ld a,h
    or l
    jr z,.bad
    push de
    call samei
    pop de
    jr z,.found
    inc ix
    inc ix
    inc ix
    inc ix
    jr .opt
.found:
    ld l,(ix+2)
    ld h,(ix+3)
    jp (hl)
.bad:
    scf
    ret
opt_root:
    call token
    ret c
    ld (rootopt),hl
    jr parse_cli
opt_ro:
    ld a,1
    ld (readonly),a
    jr parse_cli
opt_port:
    call token
    ret c
    call parse_num
    ret c
    ld a,d
    or e
    jr nz,parse_cli.bad
    ld a,h
    or l
    jr z,parse_cli.bad
    ld (port),hl
    jr parse_cli
opt_net:
    call token
    ret c
    push hl
    ld de,s_auto
    call samei
    pop hl
    jr nz,.save
    ld hl,0
.save:
    ld (netopt),hl
    jp parse_cli
opt_mode:
    call token
    ret c
    push hl
    ld de,s_auto
    call samei
    pop hl
    jp z,parse_cli
    ld de,s_unet
    call samei
    jp z,parse_cli
    ld hl,mode_msg
    call puts
    scf
    ret
mode_msg: db "Requested transport unavailable. Supported: auto, unet.",13,10,0
opt_help:
    xor a
    ld (usage_rc),a
    scf
    ret
options: dw s_root,opt_root,s_ro,opt_ro,s_port,opt_port,s_net,opt_net,s_mode,opt_mode,s_help,opt_help,0
s_help: db "/?",0
s_root: db "-root",0
s_ro: db "-ro",0
s_port: db "-port",0
s_net: db "-net",0
s_mode: db "-mode",0
s_auto: db "auto",0
s_unet: db "unet",0
argptr: dw cmd
numoverflow: db 0
digit: db 0
numbuf: ds 11,0
