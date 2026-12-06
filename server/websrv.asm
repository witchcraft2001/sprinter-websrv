; SprinterWebSrv. Resident code, stack and network buffers in WIN2.
; WIN1 is our scratch page except while libman temporarily maps the DLL.
    device NOSLOT64K
    include "dss.inc"
    include "unet.inc"
    org #8080
    db "EXE",1
    dw 128,0,0,0,0,0,start,start,#bff0
    ds 106,0
    org #8100
start:
    ld sp,#bff0
    ld hl,cmd
    ld b,(ix+0)
    inc ix
    push ix
    pop de
    ex de,hl
    ld c,b
    ld b,0
    ld a,c
    or a
    jr z,.copied
    ldir
.copied:
    xor a
    ld (de),a
    call parse_cli
    jp c,usage
    in a,(#a2)
    ld (oldpage),a
    ld bc,#013d
    rst DSS
    jp c,memfail
    ld (blockid),a
    ld bc,#0039
    rst DSS
    jp c,free_fail
    ld hl,original
    call getcwd
    jp c,fail
    ld hl,(rootopt)
    ld a,h
    or l
    jr nz,.fixed_root
    call scan_drives
    jr .appdir
.fixed_root:
    call setcwd
    jp c,root_fail
    ld hl,root
    call getcwd
    jp c,root_fail
.appdir:
    ld hl,appdir
    ld bc,#0147
    rst DSS
    jp c,restore_fail
    ld hl,appdir
    call setcwd
    jp c,restore_fail
    ld hl,stage_profile
    ld (stage),hl
    ld hl,env_net
    ld de,envbuf
    call getenv
    jp z,network_fail
    ld hl,adapters
.select:
    ld e,(hl)
    inc hl
    ld d,(hl)
    inc hl
    ld a,d
    or e
    jp z,network_fail
    push hl
    ld hl,envbuf
    call samei
    pop hl
    ld e,(hl)
    inc hl
    ld d,(hl)
    inc hl
    jr nz,.select
    ld hl,(netopt)
    ld a,h
    or l
    jr z,.selected
    push de
    inc de
    inc de
    inc de
    inc de                    ; compare tag against prefix of filename
    call iprefix
    ld a,(de)
    pop de
    jp c,network_fail
    cp '.'
    jp nz,network_fail
.selected:
    ld hl,stage_load
    ld (stage),hl
    ex de,hl
    ld (driver),hl
    ld a,1
    call LIBMAN.l_load
    jp c,network_fail
    ld (handle),hl
    ld hl,stage_caps
    ld (stage),hl
    ld b,UNET_FN_GETCAPS
    call net
    jp nz,unload_fail
    ld a,ixh
    cp HIGH UNET_ABI_VERSION
    jp nz,unload_fail
    ld a,e
    and UNET_CAP_TCP | UNET_CAP_LISTEN
    cp UNET_CAP_TCP | UNET_CAP_LISTEN
    jp nz,unload_fail
    ld a,d
    and 2
    ld (sliced),a
    ld hl,stage_init
    ld (stage),hl
    call init_net
    jp nz,done_fail
.ip:
    ld hl,stage_ip
    ld (stage),hl
    ld hl,env_ip
    ld de,envbuf
    call getenv
    jp z,done_fail
    ld hl,envbuf
    ld de,authority
    call copyz
    dec de
    ld hl,(port)
    ld a,h
    or a
    jr nz,.port
    ld a,l
    cp 80
    jr z,.ready
.port:
    ld a,':'
    ld (de),a
    inc de
    push de
    ld de,0
    call decimal
    pop de
    call copyz
.ready:
    ld hl,stage_listen
    ld (stage),hl
    call arm_listener
    jp nz,done_fail
    ld hl,(driver)
    call puts
    ld hl,banner
    call puts
    ld hl,authority
    call puts
    ld hl,msgroot
    ld de,root
    ld a,(multi_drive)
    or a
    jr z,.show_root
    ld hl,msgdrives
    ld de,drive_letters
.show_root:
    push de
    call puts
    pop hl
    call puts
    ld hl,msgrw
    ld a,(readonly)
    or a
    jr z,.mode
    ld hl,msgro
.mode:
    call puts
    ld hl,quitmsg
    call puts
listen_loop:
    xor a
    ld (peer_eof),a
    ld (transport_fault),a
    ld hl,0
    ld (available),hl
    ld (idle_started),a
    ld (idlepolls),a
.wait:
    call key
    jp c,stop_server
    call refill
    jr c,.connection_error
    ld hl,(available)
    ld a,h
    or l
    jr nz,.client
    call socket_status
    jp nz,status_fault
    ld a,e
    and UNET_ST_LISTEN | UNET_ST_ACCEPT
    jr nz,.ready
    ld a,NERR_STATE
    jp status_fault
.ready:
    xor a
    ld (recovery_count),a
    bit 0,e
    jr nz,.wait
    ld a,(idle_started)
    or a
    jr nz,.elapsed
    inc a
    ld (idle_started),a
    call clock_start
.elapsed:
    ld hl,idlepolls
    inc (hl)
    ld a,(hl)
    cp 51
    jr nc,close_client
    call elapsed
    cp 2
    jr c,.wait
    jr close_client
.connection_error:
    cp NERR_PROTO
    jr nz,.other_error
    call recv_dropped
    jr close_client
.other_error:
    cp NERR_CLOSED
    jr z,close_client
    ld hl,stage_recv
    jr recover_network
.client:
    xor a
    ld (recovery_count),a
    ld hl,0
    ld (outfill),hl
    call request
    call nc,flush              ; the staged end of the reply
    push af
    ld hl,(laststatus)
    ld a,h
    or l
    jr z,.logged
    call puts
    ld hl,crlf
    pop af
    jr nc,.log_result
    ld hl,msg_incomplete
.log_result:
    call puts
    jr close_client
.logged:
    pop af
close_client:
    call cleanup_file
    ld a,(stopping)
    or a
    jr nz,stop_server
    call socket_status
    jr nz,status_fault
    ; RECV can already have rearmed the listener after a peer FIN.
    ; Closing that state would tear down the listening socket itself.
    bit 0,e
    jr nz,.closed
    xor a
    ld b,UNET_FN_CLOSE
    call net
    ld hl,stage_close
    call nz,log_status
    call socket_status
    jr nz,status_fault
.closed:
    ld a,(transport_fault)
    or a
    jr nz,recover_network.retry
    bit 0,e
    jp nz,listen_loop
    call arm_listener
    jp z,listen_loop
listen_fault:
    ld hl,stage_listen
    jr recover_network
status_fault:
    ld hl,stage_status
recover_network:
    call log_status
.retry:
    call key
    jr c,stop_server
    ld hl,recovery_count
    inc (hl)
    ld a,(hl)
    cp 4
    jr nc,stop_error
    ld b,UNET_FN_NETDONE
    call net
    call init_net
    jr nz,.init_fault
    call arm_listener
    jr nz,listen_fault
    ld hl,msg_rearmed
    call puts
    jp listen_loop
.init_fault:
    ld hl,stage_init
    jr recover_network
stop_server:
    ld hl,msg_stopped
    call puts
    xor a
    jr stop_common
stop_error:
    ld hl,msg_failed
    call puts
    ld a,3
stop_common:
    push af
    xor a
    ld b,UNET_FN_UNLISTEN
    call net
    pop af
    jr done
done_fail:
    call net_diag
    ld a,3
done:
    push af
    ld b,UNET_FN_NETDONE
    call net
    jr unload
unload_fail:
    call net_diag
    ld a,3
    push af
unload:
    ld hl,(handle)
    call LIBMAN.l_free
    pop af
    jr restore
network_fail:
    call net_diag
restore_fail:
    ld a,3
    jr restore
root_fail:
    ld hl,msgrootfail
    call puts
    ld a,2
restore:
    push af
    ld hl,original
    call setcwd
    pop af
    jr release_page
fail:
    ld hl,msgrootfail
    call puts
    ld a,2
release_page:
    push af
    ld a,(oldpage)
    out (#a2),a
    ld a,(blockid)
    ld c,DSS_FREEMEM
    rst DSS
    pop af
exit:
    ld b,a
    ld c,DSS_EXIT
    rst DSS
free_fail:
    ld a,(blockid)
    ld c,DSS_FREEMEM
    rst DSS
memfail:
    ld a,2
    jr exit
usage:
    ld hl,help
    call puts
    ld a,(usage_rc)
    jr exit

init_net:
    ld b,UNET_FN_NETINIT
    call net
    ret nz
    ld a,(sliced)
    or a
    ret z
    ld a,UNET_OPT_SENDSLICE
    ld de,60
    ld b,UNET_FN_SETOPT
    jr net
arm_listener:
    xor a
    ld de,(port)
    ld b,UNET_FN_LISTEN
    jr net
socket_status:
    xor a
    ld b,UNET_FN_STATUS
    jr net
recv_dropped:
    ld hl,stage_recv
    jr transfer_error
transfer_error:
    cp NERR_HW
    jr z,.fault
    cp NERR_STATE
    jr nz,log_status
.fault:
    ld (transport_fault),a
    jr log_status
net_diag:
    ld hl,(stage)
    call log_status
    ld hl,msgnet
    jp puts
log_status:
    push af
    call puts
    pop af
    ld de,dispbuf
    call hexbyte
    ld hl,crlf
    call copyz
    ld hl,dispbuf
    jp puts
net:
    ld hl,(handle)
    call LIBMAN.l_call
    jr nc,.ok
    ld a,NERR_HW
    ld de,0
.ok: or a
    ret
refill:
    ld de,rx
    ld ix,quantum
; DE = WIN2 buffer, IX = its room. Out: available bytes at readptr = DE.
refill_at:
    ld (readptr),de
    ld (rxroom),ix
    ld a,(peer_eof)
    or a
    jr nz,.closed
    xor a
    ld iy,40
    ld b,UNET_FN_RECV
    call net
    jr z,.save
    cp NERR_RECV_TIMEOUT
    jr z,.idle
    cp NERR_CLOSED
    jr nz,.err
    ld (peer_eof),a
    ld a,d
    or e
    jr z,.closed
.save:
    ld a,ixl
    and UNET_RXF_LOST
    jr nz,.lost
    ld hl,(rxroom)
    or a
    sbc hl,de
    jr c,.lost
    jr .intact
.idle:
    ld de,0
.intact:
    ld (available),de
    or a
    ret
.lost:
    ld a,NERR_PROTO
    jr .err
.closed:
    ld a,NERR_CLOSED
.err:
    scf
    ret
; Only WIN2 buffers can cross the DLL boundary. A reply is staged in iobuf
; behind the bytes already there and goes out when iobuf is full or at
; flush, so its header shares a SEND (one round trip) with the body. Disk
; reads go straight into iobuf. One SEND owns iobuf until it returns.
; HL = source, BC = length. CF on a failed SEND.
send:
    ld a,b
    or c
    ret z
    push bc
    ex de,hl                   ; DE = source
    ld hl,iosize
    ld bc,(outfill)
    or a
    sbc hl,bc                  ; HL = room, never 0 after a full flush
    pop bc
    push bc
    or a
    sbc hl,bc
    jr nc,.fits
    add hl,bc
    ld b,h
    ld c,l                     ; BC = room
.fits:
    pop hl
    or a
    sbc hl,bc
    push hl                    ; length still to stage
    ld hl,(outfill)
    push hl
    add hl,bc
    ld (outfill),hl
    pop hl
    push bc
    ld bc,iobuf
    add hl,bc
    pop bc
    ex de,hl                   ; HL = source, DE = staging position
    ldir
    ex (sp),hl                 ; save the source, HL = length left
    push hl
    ld hl,(outfill)
    ld de,iosize
    or a
    sbc hl,de
    jr nz,.more
    call flush
    jr c,.failed
.more:
    pop bc
    pop hl
    jr send
.failed:
    pop bc
    pop hl
    ret
; Send the staged bytes. CF on failure; the staging is empty either way.
flush:
    ld bc,(outfill)
    ld a,b
    or c
    ret z
    ld hl,0
    ld (outfill),hl
send_tx:                       ; BC bytes at iobuf
    call key
    ret c
    ld (send_count),bc
    ld hl,65535
    ld (ackprefix),hl
    ld hl,0
    ld (stallpolls),hl
.retry:
    ld ix,(send_count)
    ld de,iobuf
    xor a
    ld b,UNET_FN_SEND
    call net
    cp NERR_AGAIN
    jr nz,.result
    ld hl,(ackprefix)
    or a
    sbc hl,de
    jr z,.stalled
    ld (ackprefix),de
    ld hl,0
    ld (stallpolls),hl
    call clock_start
.stalled:
    ; A sliced SEND returns after every segment and receive step, which
    ; is about a millisecond on RTL. Keyboard and clock are checked on
    ; every 16th resume. The peer gets stallsecs without any new ACK, far
    ; beyond a DLL retransmission; the poll bound only covers a clock
    ; that does not advance.
    ld hl,(stallpolls)
    inc hl
    ld (stallpolls),hl
    ld a,l
    and 15
    jr nz,.retry
    call key
    jr c,.abort
    ld a,h
    cp high stallbound
    jr nc,.abort
    call elapsed
    cp stallsecs
    jr c,.retry
.abort:
    ld a,(stopping)
    or a
    jr nz,.drain
    ld a,NERR_TIMEOUT
    ld hl,stage_send
    call log_status
.drain:
    ; Both Ethernet backends cancel a pending send in CLOSE. The ESP
    ; backend requires one last identical SEND. Switching its documented
    ; slice to zero gives the parked AT parser its normal finite timeout.
    ld hl,(driver)
    ld de,dllesp
    or a
    sbc hl,de
    jr nz,.err
    ld de,0
    ld a,UNET_OPT_SENDSLICE
    ld b,UNET_FN_SETOPT
    call net
    ld ix,(send_count)
    ld de,iobuf
    xor a
    ld b,UNET_FN_SEND
    call net
    ld de,60
    ld a,UNET_OPT_SENDSLICE
    ld b,UNET_FN_SETOPT
    call net
    jr .err
.result:
    ld hl,(send_count)
    or a
    jr nz,.failure
    sbc hl,de
    ret z
    ld a,NERR_SEND
.failure:
    ld hl,stage_send
    call transfer_error
.err:
    scf
    ret
sendz:
    push hl
    call strlen
    pop hl
    jp send
key:
    push hl,bc,de
    ld c,DSS_SCANKEY
    rst DSS
    jr z,.no
    ld a,e
    cp 27
    jr z,.yes
    ld a,b
    and KB_CTRL | KB_L_CTRL | KB_R_CTRL
    jr z,.no
    ld a,d
    cp #ac
    jr z,.yes
    ld a,e
    cp 3
    jr nz,.no
.yes:
    ld a,1
    ld (stopping),a
    scf
    jr .end
.no: or a
.end:
    pop de,bc,hl
    ret
clock_start:
    ld c,DSS_SYSTIME
    rst DSS
    ld a,b
    ld (started),a
    ret
elapsed:
    ld c,DSS_SYSTIME
    rst DSS
    ld a,(started)
    ld c,a
    ld a,b
    sub c
    ret nc
    add a,60
    ret
getenv:
    ld bc,#0146
    rst DSS
    jr c,.missing
    or a
    ret
.missing: xor a
    ret
getcwd:
    push hl
    ld c,DSS_CURDISK
    rst DSS
    pop hl
    ret c
    add a,65
    ld (hl),a
    inc hl
    ld (hl),58
    inc hl
    ld c,DSS_CURDIR
    rst DSS
    ret
setcwd:
    ld a,(hl)
    or a
    ret z
    ld c,DSS_CHDIR
    rst DSS
    ret
; Probe only hard disk letters, keeping the shell's original path for exit.
scan_drives:
    ld hl,#5c3a
    ld (root+1),hl
    xor a
    ld (root+3),a
    inc a
    ld (multi_drive),a
    ld de,drive_letters
    ld a,'C'
.next:
    ld (root),a
    ld hl,root
    push de
    call setcwd
    pop de
    ld a,(root)
    jr c,.skip
    ld (de),a
    inc de
.skip:
    inc a
    cp 'G'
    jr nz,.next
    ret
log_request:
    push hl
    ld a,(method)
    ld hl,log_get
    cp 'G'
    jr z,.print
    ld hl,log_put
    cp 'P'
    jr z,.print
    ld hl,log_patch
    cp 'R'
    jr z,.print
    ld hl,log_delete
    cp 'D'
    jr z,.print
    ld hl,log_post
    cp 'C'
    jr z,.print
    ld hl,log_head
.print:
    call puts
    pop hl
    call puts
    ld hl,log_sep
    jp puts
log_get: db "GET ",0
log_put: db "PUT ",0
log_patch: db "PATCH ",0
log_delete: db "DELETE ",0
log_post: db "POST ",0
log_head: db "HEAD ",0
log_sep: db "  ",0
puts:
    ld c,DSS_PCHARS
    rst DSS
    ret
    include "util.asm"
    include "http.asm"
    include "files.asm"
    include "libman13.asm"

quantum equ 2144
; rx and tx are one I/O area. A request is parsed out of rx before the first
; reply byte is staged, so the reply and a PUT body may use all of it.
iobuf equ rx
iosize equ 2*quantum
; The command line is parsed before the first network call.
cmd equ iobuf
    assert iosize >= 256
; UNETRTL receive MSS. With less room left the next segment would be split,
; so a PUT body is written out first.
rxsegment equ 536
; SEND without a new ACK gives up after stallsecs, the body idle limit of
; specs.md section 4, or after stallbound resumes if the clock stands still.
stallsecs equ 30
stallbound equ #8000
; WIN1 scratch. Headers/list share lifetime but use distinct memory so that
; parsed HTTP field pointers survive construction of the response.
headers equ #4000
listing equ #5001
original equ #6901
root equ original+260
appdir equ root+260
pathbuf equ appdir+256
diskpath equ pathbuf+768
findbuf equ diskpath+272
envbuf equ findbuf+256
authority equ envbuf+256
reshead equ authority+264
    assert reshead+1024 < #8000
sliced: db 0
send_count: dw 0
ackprefix: dw 0
stallpolls: dw 0
outfill: dw 0
rxroom: dw 0
handle: dw 0
driver: dw 0
port: dw 8080
rootopt: dw 0
multi_drive: db 0
drive_letters: ds 5,0
netopt: dw 0
readonly: db 0
oldpage: db 0
blockid: db 0
usage_rc: db 1
peer_eof: db 0
started: db 0
idlepolls: db 0
idle_started: db 0
stopping: db 0
recovery_count: db 0
transport_fault: db 0
readptr: dw 0
available: dw 0
env_net: db "NET",0
env_ip: db "NET_IP",0
adapters: dw tagrtl,dllrtl,tag509,dll509,tagwifi,dllesp,tagesp,dllesp,0
tagrtl: db "RTL",0
tag509: db "509B",0
tagwifi: db "WIFI",0
tagesp: db "ESP",0
dllrtl: db "UNETRTL.DLL",0
dll509: db "UNET509B.DLL",0
dllesp: db "UNETESP.DLL",0
banner: db "  http://",0
msgroot: db "/  Root: ",0
msgdrives: db "/  Drives: ",0
msgrw: db "  Read/write",0
msgro: db "  Read only",0
quitmsg: db 13,10,"Esc / Ctrl+C to stop",13,10,0
stage: dw stage_profile
stage_profile: db "NET profile #",0
stage_load: db "Load driver #",0
stage_caps: db "Driver capabilities #",0
stage_init: db "Driver NETINIT/SETOPT #",0
stage_ip: db "NET_IP #",0
stage_listen: db "Server TCP LISTEN #",0
stage_recv: db "Server TCP RECV #",0
stage_status: db "Server TCP STATUS #",0
stage_close: db "Server TCP CLOSE #",0
stage_send: db "Server TCP SEND #",0
msg_rearmed: db "Listening again",13,10,0
msg_stopped: db "Server stopped by keyboard.",13,10,0
msg_failed: db "Server stopped: TCP recovery failed.",13,10,0
msg_incomplete: db " (response incomplete)",13,10,0
msgnet: db "Network unavailable: check NET, kit DLL and NETCFG/IFUP or NETUP.",13,10,0
msgrootfail: db "Cannot open server root.",13,10,0
help: db "WEBSRV [-root DIR] [-port 1..65535] [-ro] [-net AUTO|RTL|509B|ESP]",13,10,"       [-mode auto|unet]   Esc / Ctrl+C exits.",13,10,0
rx: ds quantum,0
tx: ds quantum,0
    assert tx == rx+quantum
    assert $ < #bc00
