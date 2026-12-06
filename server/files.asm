    include "paths.asm"
find:
    ld de,findbuf
    ld a,#37
    ld bc,DSS_FIND_FIRST
    rst DSS
    ret

serve_drives:
    ld a,(resource)
    dec a
    jp nz,err_path
    ld a,(method)
    cp 'G'
    ld hl,allow_list
    jp nz,method_allowed
    ld hl,(reqcursor)
    ld a,h
    or l
    jp nz,err_stale
    ld hl,jdrive_root
    ld de,listing
    call append
    ld hl,drive_letters
.entry:
    ld a,(hl)
    or a
    jp z,end_list
    push hl
    ld hl,jname
    call append
    pop hl
    ld a,(hl)
    inc hl
    push hl
    call emit
    ld hl,jdisk
    call append
    pop hl
    ld a,(hl)
    or a
    jp z,end_list
    ld a,','
    call emit
    jr .entry

; DSS owns the directory enumeration position. Reopen on continuation and
; skip exactly the number of eligible entries already returned.
serve_list:
    ld hl,diskpath
    call setcwd
    jp c,disk_error
    ld hl,(reqcursor)
    ld a,h
    or l
    ld hl,0
    jr z,.position
    ld a,(validcursor)
    or a
    jp z,err_stale
    ld a,(root)
    ld hl,cursor_drive
    cp (hl)
    jp nz,err_stale
    ld hl,(reqcursor)
    ld de,cursortext
    call samei
    jp nz,err_stale
    ld hl,diskpath
    ld de,cursorpath
    call samei
    jp nz,err_stale
    ld hl,(cursoroffset)
.position:
    ld (skip),hl
    xor a
    ld (nentries),a
    ld de,listing
    ld hl,jpath
    call append
    ld hl,pathbuf
    call append
    ld hl,jwrite
    call append
    ld hl,jtrue
    ld a,(readonly)
    or a
    jr z,.access
    ld hl,jfalse
.access:
    call append
    ld hl,jentries
    call append
    ld (outptr),de
    ld hl,mask
    call find
.loop:
    jr c,.end
    call key
    ret c
    ld a,(findbuf+32)
    and FA_LABEL
    jr nz,.next
    ld a,(findbuf+33)
    cp '.'
    jr z,.next
    ld hl,(skip)
    ld a,h
    or l
    jr z,.entry
    dec hl
    ld (skip),hl
    jr .next
.entry:
    ld a,(nentries)
    cp 32
    jr z,.more
    ld de,(outptr)
    or a
    jr z,.first
    ld a,','
    call emit
.first:
    call append_entry
    ld (outptr),de
    ld hl,nentries
    inc (hl)
.next:
    ld de,findbuf
    ld bc,DSS_FIND_NEXT
    rst DSS
    jr .loop
.end:
    cp E_FILE_NOT_FOUND
    jp nz,disk_error
    ld de,(outptr)
    jr end_list
.more:
    ld hl,(reqcursor)
    ld a,h
    or l
    ld hl,0
    jr z,.advance
    ld hl,(cursoroffset)
.advance:
    ld bc,32
    add hl,bc
    jp c,err_io
    ld (cursoroffset),hl
    ld a,(root)
    ld (cursor_drive),a
    ld hl,diskpath
    ld de,cursorpath
    call copyz
    ld hl,(serial)
    ld de,(serial+2)
    inc hl
    ld a,h
    or l
    jr nz,.token
    inc de
.token:
    ld (serial),hl
    ld (serial+2),de
    call decimal
    ld de,cursortext
    call copyz
    ld a,1
    ld (validcursor),a
    ld de,(outptr)
    ld hl,jnext
    call append
    ld a,34
    call emit
    ld hl,cursortext
    call append
    ld a,34
    call emit
    jr finish_list
end_list:
    ld hl,jnext
    call append
    ld hl,jnull
    call append
finish_list:
    ld a,(multi_drive)
    or a
    jr z,.end
    ld hl,jdrives
    call append
    ld hl,drive_letters
    call append
    ld a,34
    call emit
.end:
    ld hl,jend
    call copyz
    ld hl,s200
    jp json_reply
append_entry:
    ld hl,jname
    call append
    ld hl,findbuf+33
.name:
    ld a,(hl)
    inc hl
    or a
    jr z,.kind
    cp 34
    jr z,.escape
    cp 92
    jr nz,.encode
.escape:
    push af
    ld a,92
    call emit
    pop af
.encode:
    call append_oem
    jr .name
.kind:
    ld a,(findbuf+32)
    and FA_DIRECTORY
    ld hl,jdir
    jr nz,.info
    ld hl,jfile
    call append
    push de
    ld hl,(findbuf+28)
    ld de,(findbuf+30)
    call decimal
    pop de
.info:
    call append
    ld hl,jtime
    call append
    call fat_time
    ld a,'}'
    jp emit
fat_time:
    ld hl,(findbuf+24)
    ld a,h
    or l
    ld hl,jnull
    jp z,append
    ld a,34
    call emit
    push de
    ld a,(findbuf+25)
    srl a
    ld h,0
    ld l,a
    ld de,1980
    add hl,de
    ld de,0
    call decimal
    pop de
    call append
    ld a,'-'
    call emit
    ld hl,(findbuf+24)
    add hl,hl
    add hl,hl
    add hl,hl
    ld a,h
    and 15
    call two_digits
    ld a,'-'
    call emit
    ld a,(findbuf+24)
    and 31
    call two_digits
    ld a,'T'
    call emit
    ld a,(findbuf+23)
    rrca
    rrca
    rrca
    and 31
    call two_digits
    ld a,':'
    call emit
    ld hl,(findbuf+22)
    add hl,hl
    add hl,hl
    add hl,hl
    ld a,h
    and 63
    call two_digits
    ld a,':'
    call emit
    ld a,(findbuf+22)
    and 31
    add a,a
    call two_digits
    ld a,34
    jp emit
two_digits:
    ld b,'0'
.loop:
    cp 10
    jr c,.write
    sub 10
    inc b
    jr .loop
.write:
    add a,'0'
    ex af,af'
    ld a,b
    call emit
    ex af,af'
    jp emit

serve_file:
    call file_parent
    jp c,disk_error
    ld de,dispbuf
    ld hl,attachment
    call append
    ld hl,(basename)
.ascii:
    ld a,(hl)
    inc hl
    or a
    jr z,.extended
    bit 7,a
    jr z,.literal
    ld a,'_'
.literal:
    call emit
    jr .ascii
.extended:
    ld hl,filename8
    call append
    ld hl,(basename8)
.percent:
    ld a,(hl)
    inc hl
    or a
    jr z,.ready
    ld c,a
    ld a,'%'
    call emit
    ld a,c
    call hexbyte
    jr .percent
.ready:
    ld hl,crlf
    call copyz
    ld hl,dispbuf
    ld (extra),hl
    ld hl,0
    ld (currenttag),hl
    ld hl,octets
    ld (mime),hl
    ld hl,(basename)
    jr download
serve_ui:
    ld hl,appdir
    call setcwd
    jp c,disk_error
    ld hl,htmltype
    ld (mime),hl
    ld hl,uiheaders
    ld (extra),hl
    ld hl,uitag
    ld (currenttag),hl
    call accepts_gzip
    ld hl,uiname
    jr nc,download
    ld hl,gztag
    ld (currenttag),hl
    ld hl,gzheaders
    ld (extra),hl
    ld hl,gzname
download:
    push hl
    call find
    pop hl
    jp c,disk_error
    ld a,(findbuf+32)
    and FA_DIRECTORY | FA_LABEL
    jp nz,err_missing
    ld a,FM_READ
    ld c,DSS_OPEN_FILE
    rst DSS
    jp c,disk_error
    call remember_open
    ld hl,findbuf+28
    ld de,declared
    ld bc,4
    ldir
    ld hl,declared
    call set_remaining
    ld de,(currenttag)
    ld a,d
    or e
    jr z,.headers
    ld hl,(etagval)
    ld a,h
    or l
    jr z,.headers
    call samei
    jr nz,.headers
    ld hl,s304
    ld de,(mime)
    jp response               ; 304 may report length of the 200 representation
.headers:
    ld hl,s200
    ld de,(mime)
    call response
    ret c
    ld a,(method)
    cp 'H'
    ret z
.block:
    ; Whole sectors fill the room behind the staged bytes: the first read
    ; shares a SEND with the header and every later one starts on a sector.
    ld hl,iosize
    ld de,(outfill)
    or a
    sbc hl,de
    ld l,0
    res 0,h
    ex de,hl
    ld hl,(remaining+2)
    ld a,h
    or l
    jr nz,.read
    ld hl,(remaining)
    ld a,h
    or l
    ret z
    or a
    sbc hl,de
    jr nc,.read
    ld de,(remaining)
.read:
    ld hl,(outfill)
    ld bc,iobuf
    add hl,bc
    ld a,(fh)
    ld c,DSS_READ_FILE
    rst DSS
    ret c
    ld a,d
    or e
    ret z
    push de
    call consume
    pop bc
    ret c
    ld hl,(outfill)
    add hl,bc
    ld (outfill),hl
    call flush
    ret c
    jr .block
; Select an explicitly accepted gzip coding. An absent token, q=0 or
; an unrecognised parameter falls back to the identity representation.
accepts_gzip:
    ld de,(encodingval)
    ld a,d
    or e
    ret z
.token:
    call .space
    ld hl,gzip_token
    call iprefix
    jr c,.skip
    call .space
    or a
    jr z,.yes
    cp ','
    jr z,.yes
    cp ';'
    jr nz,.skip
    inc de
    call .space
    ld hl,qweight
    call iprefix
    jr c,.skip
    ld a,(de)
    cp '1'
    jr z,.yes
    cp '0'
    jr nz,.skip
    inc de
    ld a,(de)
    cp '.'
    jr nz,.skip
.fraction:
    inc de
    ld a,(de)
    cp '0'
    jr z,.fraction
    cp '1'
    jr c,.skip
    cp '9'+1
    jr c,.yes
.skip:
    ld a,(de)
    or a
    ret z
    inc de
    cp ','
    jr nz,.skip
    jr .token
.space:
    ld a,(de)
    cp ' '
    jr z,.advance
    cp 9
    ret nz
.advance:
    inc de
    jr .space
.yes:
    scf
    ret
gzip_token: db "gzip",0
qweight: db "q=",0
currenttag: dw 0
hexbyte:
    push af
    rrca
    rrca
    rrca
    rrca
    call .digit
    pop af
.digit:
    and 15
    add a,'0'
    cp '9'+1
    jr c,.emit
    add a,'A'-'9'-1
.emit:
    jp emit
serve_directory:
    call file_parent           ; Resolve the parent and reject the published root.
    jp c,disk_error
    ld a,(method)
    cp 'D'
    ld hl,(basename)
    jr z,.delete_check
    call find
    ; MKDIR alone only checks for a directory of that name. FFIRST also
    ; rejects a regular file with the same name.
    jp nc,err_exists
    cp E_FILE_NOT_FOUND
    jp nz,disk_error
    call key
    ret c
    ld hl,(basename)
    ld c,DSS_MKDIR
    rst DSS
    jp mutation_result
.delete_check:
    call find
    jp c,disk_error
    ld a,(findbuf+32)
    and FA_DIRECTORY | FA_LABEL
    cp FA_DIRECTORY
    jp nz,err_missing
    ld a,(findbuf+32)
    and FA_READONLY
    jp nz,err_ro
    call key
    ret c
    ld hl,(basename)
    ld c,#1c                   ; DSS RMDIR checks for emptiness.
    rst DSS
    jp mutation_result

serve_delete:
    call locate_regular
    jp c,disk_error
    call key
    ret c
    ld hl,(basename)
    ld c,DSS_DELETE
    rst DSS
    jr mutation_result

serve_rename:
    ld hl,(newnameval)
    ld a,h
    or l
    jp z,err_name
    call decode_path
    jp c,err_name
    ld a,(hl)
    or a
    jp nz,err_bad
    ld hl,pathbuf
    ld de,newname
    call component_to_dss
    jp c,err_name
    ld a,(hl)
    or a
    jp nz,err_name
    ld (de),a
    ld hl,newname
    call strlen
    ld hl,(basename)
    ld de,diskpath
    or a
    sbc hl,de
    add hl,bc
    call check_path_length
    jp c,err_name
    call locate_regular
    jp c,disk_error
    ld hl,newname
    call find
    jp nc,err_exists
    cp E_FILE_NOT_FOUND
    jp nz,disk_error
    call key
    ret c
    ld hl,(basename)
    ld de,newname
    ld c,#10
    rst DSS
mutation_result:
    jp c,disk_error
    xor a
    ld (validcursor),a
    ld hl,s204
    ld (laststatus),hl
    ld hl,empty_response
    jp sendz

locate_regular:
    call file_parent
    ret c
    ld hl,(basename)
    call find
    ret c
    ld a,(findbuf+32)
    and FA_DIRECTORY | FA_LABEL
    jr nz,.missing
    ld a,(findbuf+32)
    and FA_READONLY
    ret z
    ld a,8                     ; DSS READONLY
    scf
    ret
.missing:
    ld a,E_FILE_NOT_FOUND
    scf
    ret

s204: db "204 No Content",0
empty_response: db "HTTP/1.1 204 No Content",13,10,"Connection: close",13,10,"Cache-Control: no-store",13,10,"X-Content-Type-Options: nosniff",13,10,13,10,0
newname: ds 13,0

serve_put:
    call file_parent
    jp c,disk_error
    xor a
    ld (replacing),a
    ld hl,(basename)
    call find
    jr nc,.exists
    cp E_FILE_NOT_FOUND
    jp nz,disk_error
    jr .create
.exists:
    ld a,(findbuf+32)
    and FA_DIRECTORY | FA_LABEL
    jp nz,err_not_file
    ld hl,(overwriteval)
    ld a,h
    or l
    jp z,err_exists
    ld a,(findbuf+32)
    and FA_READONLY
    jp nz,err_ro
    ld a,1
    ld (replacing),a
.create:
    ld b,0                     ; 256 CREATE.NEW attempts, never truncate
.try:
    push bc
    ld de,tempname+2
    call temporary_number
    ld hl,tempname
    ld de,(basename)
    call samei
    jr z,.again
    ld hl,tempname
    ld a,FA_ARCHIVE
    ld c,DSS_CREATE_FILE
    rst DSS
    jr nc,.created
    cp E_FILE_EXISTS
    jr z,.again
    cp 15
    jr z,.again
    pop bc
    jp disk_error
.again:
    pop bc
    djnz .try
    jp err_space
.created:
    pop bc
    call remember_open
    ld a,1
    ld (temp_owned),a
    ld hl,length32
    call set_remaining
    ld hl,(expectval)
    ld a,h
    or l
    jr z,.start
    ld hl,continue100
    call sendz
    call nc,flush
    ret c
.start:
    ; The body collects in the whole I/O area, starting with the bytes that
    ; came with the header. The temp file starts at offset 0 and gets whole
    ; 512-byte sectors until the tail, so DSS never reads back a partial
    ; sector to merge it, and one WRITE carries up to 4 KiB.
    ld de,(available)
    ld (bodyfill),de
    ld a,d
    or e
    jr z,.counted
    call consume
    jp c,err_bad
    ld bc,(bodyfill)
    ld hl,(readptr)
    ld de,iobuf
    ldir                       ; readptr >= iobuf, so copying forward is safe
.counted:
    call clock_start
    ld hl,0
    ld (bodypolls),hl
.body:
    call key
    ret c
    ld hl,(remaining)
    ld de,(remaining+2)
    ld a,h
    or l
    or d
    or e
    jp z,.tail
    ld hl,iosize-rxsegment
    ld de,(bodyfill)
    or a
    sbc hl,de
    jr c,.sectors              ; a whole segment no longer fits
    ld hl,(bodypolls)
    inc hl
    ld (bodypolls),hl
    ld a,h
    cp 3
    jp nc,err_timeout
    call elapsed
    cp 30
    jp nc,err_timeout
    ld de,(bodyfill)
    ld hl,iosize
    or a
    sbc hl,de
    push hl
    pop ix                     ; IX = room
    ld hl,iobuf
    add hl,de
    ex de,hl
    call refill_at
    jp c,recv_dropped
    ld de,(available)
    ld a,d
    or e
    jr z,.body
    call consume
    jp c,err_bad
    ld hl,(bodyfill)
    ld de,(available)
    add hl,de
    ld (bodyfill),hl
    ld hl,0
    ld (bodypolls),hl
    call clock_start
    jr .body
.sectors:
    ; More than iosize-rxsegment bytes are here: at least seven sectors.
    ld de,(bodyfill)
    ld e,0
    res 0,d
    push de
    ld hl,iobuf
    ld a,(fh)
    ld c,DSS_WRITE
    rst DSS
    pop bc
    jp c,disk_error
    ld hl,(bodyfill)
    or a
    sbc hl,bc
    ld (bodyfill),hl
    ld a,h
    or l
    jr z,.moved
    push hl
    ld hl,iobuf
    add hl,bc
    pop bc
    ld de,iobuf
    ldir                       ; the tail is shorter than what was written
.moved:
    call clock_start
    jp .body
.tail:
    ld de,(bodyfill)
    ld a,d
    or e
    jr z,.verify
    ld hl,iobuf
    ld a,(fh)
    ld c,DSS_WRITE
    rst DSS
    jp c,disk_error
.verify:
    call close_file
    jp c,disk_error
    ld hl,tempname
    call find
    jp c,disk_error
    ld hl,findbuf+28
    ld de,length32
    ld b,4
.compare:
    ld a,(de)
    cp (hl)
    jp nz,err_io
    inc hl
    inc de
    djnz .compare
    call key
    ret c
    ld a,(replacing)
    or a
    jr z,.publish_new
    call choose_backup
    jp c,disk_error
    ld hl,(basename)
    call find
    jp c,disk_error
    ld a,(findbuf+32)
    and FA_DIRECTORY | FA_LABEL
    jp nz,err_not_file
    ld a,(findbuf+32)
    and FA_READONLY
    jp nz,err_ro
    ld hl,(basename)
    ld de,backupname
    call rename_entry
    jp c,disk_error
    call publish_temp
    jr c,.restore
    call delete_backup
    jr .reply
.restore:
    push af
    ld hl,backupname
    ld de,(basename)
    call rename_entry
    call c,log_backup
    pop af
    jp disk_error
.publish_new:
    call publish_temp
    jp c,disk_error
.reply:
    ld de,listing
    ld hl,jpath
    call append
    ld hl,pathbuf
    call append
    ld hl,jsize
    call append
    push de
    ld hl,(length32)
    ld de,(length32+2)
    call decimal
    pop de
    call append
    ld hl,jend
    call copyz
    ld hl,s201
    ld a,(replacing)
    or a
    jr z,.done
    ld hl,s200
.done:
    jp json_reply

; Pick a free 8.3 name without taking ownership of existing backups.
choose_backup:
    ld b,0
.try:
    push bc
    ld de,backupname+2
    call temporary_number
    ld hl,backupname
    call find
    pop bc
    jr c,.available
    djnz .try
    ld a,10                     ; DSS disk full
    scf
    ret
.available:
    cp E_FILE_NOT_FOUND
    ret z
    scf
    ret
temporary_number:
    ld hl,(tempseq)
    inc hl
    ld (tempseq),hl
    ld a,h
    call hexbyte
    ld a,l
    jp hexbyte
publish_temp:
    ld hl,tempname
    ld de,(basename)
    call rename_entry
    ret c
    xor a
    ld (temp_owned),a
    ld (validcursor),a
    ret
rename_entry:
    ld c,#10
    rst DSS
    ret
delete_backup:
    ld hl,backupname
    ld c,DSS_DELETE
    rst DSS
    ret nc
log_backup:
    xor a
    ld (validcursor),a
    ld hl,backup_warning
    call puts
    ld hl,backupname
    call puts
    ld hl,crlf
    jp puts

set_remaining:
    ld de,remaining
    ld bc,4
    ldir
    ret
consume:
    ld hl,(remaining)
    or a
    sbc hl,de
    ld (remaining),hl
    ld hl,(remaining+2)
    ld de,0
    sbc hl,de
    ld (remaining+2),hl
    ret
remember_open:
    ld (fh),a
    ld a,1
    ld (opened),a
    ret
close_file:
    ld a,(opened)
    or a
    ret z
    xor a
    ld (opened),a
    ld a,(fh)
    ld c,DSS_CLOSE_FILE
    rst DSS
    ret
cleanup_file:
    call close_file
    call c,log_cleanup
    ld a,(temp_owned)
    or a
    ret z
    ld hl,tempname
    ld c,DSS_DELETE
    rst DSS
    call c,log_cleanup
    xor a
    ld (temp_owned),a
    ret
log_cleanup:
    ld hl,cleanup_warning
    jp puts
disk_error:
    push af
    ld hl,diskmsg
    call puts
    pop af
    push af
    ld de,dispbuf
    call hexbyte
    ld hl,crlf
    call copyz
    ld hl,dispbuf
    call puts
    ld hl,no_store
    ld (extra),hl
    pop af
    cp #10
    jp z,err_name
    cp #13
    jp z,err_forbidden
    cp 3
    jp z,err_missing
    cp 4
    jp z,err_missing
    cp 7
    jp z,err_exists
    cp 15
    jp z,err_exists
    cp 9
    jp z,err_space
    cp 10
    jp z,err_space
    cp 11
    jp z,err_not_empty
    cp 8
    jp z,err_ro
    cp #18
    jp z,err_ro
    jp err_io

mask: db "*.*",0
jpath: db '{"path":"',0
jwrite: db '","writable":',0
jtrue: db 'true',0
jfalse: db 'false',0
jentries: db ',"entries":[',0
jname: db '{"name":"',0
jdir: db '","kind":"dir","size":null',0
jfile: db '","kind":"file","size":',0
jtime: db ',"mtime":',0
jsize: db '","size":',0
jnext: db '],"next":',0
jdrive_root: db '{"path":"/","writable":false,"entries":[',0
jdisk: db ':","kind":"dir","size":null,"mtime":null}',0
jdrives: db ',"drives":"',0
jnull: db 'null',0
jend: db '}',0
octets: db "application/octet-stream",0
htmltype: db "text/html; charset=utf-8",0
attachment: db 'Content-Disposition: attachment; filename="',0
filename8: db 34,"; filename*=UTF-8''",0
s304: db "304 Not Modified",0
    include "ui.inc"
backup_warning: db "Original retained as ",0
cleanup_warning: db "DSS cleanup failed",13,10,0
diskmsg: db "DSS file error #",0
bodypolls: dw 0
bodyfill: dw 0
remaining: dd 0
mime: dw 0
fh: db 0
opened: db 0
temp_owned: db 0
replacing: db 0
tempseq: dw 0
tempname: db "WS0000.TMP",0
backupname: db "WB0000.BAK",0
serial: dd 0
skip: dw 0
validcursor: db 0
cursor_drive: db 0
cursoroffset: dw 0
cursortext: ds 11,0
nentries: db 0
outptr: dw 0
cursorpath equ reshead+1024
dispbuf equ cursorpath+256
    assert dispbuf+240 < #8000
