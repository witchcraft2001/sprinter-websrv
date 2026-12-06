; Request line and headers are parsed in place. The RX cursor always points
; at the first unconsumed byte, including body bytes in the final header RX.
request:
    xor a
    ld hl,fields
    ld de,fields+1
    ld bc,fields_end-fields-1
    ld (hl),a
    ldir
    ld hl,no_store
    ld (extra),hl
    ld hl,headers
    ld (head_end),hl
    xor a
    ld (line_done),a
    ld (recv_polls),a
    call clock_start
.more:
    ld hl,(available)
    ld a,h
    or l
    jr nz,.bytes
    call key
    ret c
    call elapsed
    cp 10
    jp nc,err_timeout
    call refill
    jp c,recv_dropped
    ld hl,(available)
    ld a,h
    or l
    jr z,.idle
    xor a
    ld (recv_polls),a
    call clock_start
    jr .more
.idle:
    ld hl,recv_polls
    inc (hl)
    jp z,err_timeout
    jr .more
.bytes:
    push hl
    pop bc
    ld hl,(readptr)
    ld de,(head_end)
.scan:
    ld a,(hl)
    or a
    jp z,err_bad
    ldi
    ld a,d
    cp high (headers+4096)
    jr c,.room
    ld a,e
    or a
    jp nz,err_largehead
.room:
    ld a,(line_done)
    or a
    jr nz,.anyline
    ld a,d
    cp high (headers+1024)
    jr c,.anyline
    ld a,e
    or a
    jp nz,err_uri
.anyline:
    dec hl
    ld a,(hl)
    inc hl
    cp 10
    jr nz,.next
    ld a,1
    ld (line_done),a
    push de,hl
    ex de,hl
    ld a,h
    cp high headers
    jr nz,.look
    ld a,l
    cp 2
    jr c,.badline
.look:
    dec hl
    dec hl
    ld a,(hl)
    cp 13
    jp nz,.badline
    ld a,h
    cp high headers
    jr nz,.look4
    ld a,l
    cp 2
    jr c,.line
.look4:
    dec hl
    ld a,(hl)
    cp 10
    jr nz,.line
    dec hl
    ld a,(hl)
    cp 13
    jr nz,.line
    pop hl,de
    ld (readptr),hl
    ld (available),bc
    jp parse_http
.badline:
    pop hl,de
    jp err_bad
.line:
    pop hl,de
.next:
    ld a,b
    or c
    jr nz,.scan
    ld (head_end),de
    ld (available),bc
    jp .more

parse_http:
    ld hl,headers
    ld de,methods
.method:
    ld a,(de)
    or a
    jp z,err_method
    ld c,a
    inc de
    push de,hl
.methodchar:
    ld a,(de)
    cp (hl)
    jr nz,.nomethod
    inc de
    inc hl
    cp ' '
    jr nz,.methodchar
    pop de,de
    ld a,c
    ld (method),a
    jr .target
.nomethod:
    pop hl,de
.skip:
    ld a,(de)
    inc de
    cp ' '
    jr nz,.skip
    jr .method
.target:
    ld (target),hl
    ld bc,1024
.targetbyte:
    ld a,(hl)
    cp ' '
    jr z,.version
    jp c,err_bad
    inc hl
    dec bc
    ld a,b
    or c
    jr nz,.targetbyte
    jp err_uri
.version:
    ld (hl),0
    inc hl
    ex de,hl
    ld hl,version
    call iprefix
    jp c,err_bad
    ld a,(de)
    cp 13
    jp nz,err_bad
    inc de
    ld a,(de)
    cp 10
    jp nz,err_bad
    inc de
    ex de,hl
.header:
    ld a,(hl)
    cp 13
    jr nz,.field
    inc hl
    ld a,(hl)
    cp 10
    jp nz,err_bad
    jp dispatch
.field:
    ld a,(fieldcount)
    inc a
    cp 33
    jp nc,err_largehead
    ld (fieldcount),a
    ld (hname),hl
.name:
    ld a,(hl)
    cp ':'
    jr z,.value
    cp 33
    jp c,err_bad
    inc hl
    jr .name
.value:
    ld (hl),0
    inc hl
.trim:
    ld a,(hl)
    cp ' '
    jr z,.space
    cp 9
    jr nz,.startval
.space:
    inc hl
    jr .trim
.startval:
    ld (hvalue),hl
.endval:
    ld a,(hl)
    cp 13
    jr z,.eol
    cp 10
    jp z,err_bad
    inc hl
    jr .endval
.eol:
    ld (hl),0
    inc hl
    ld a,(hl)
    cp 10
    jp nz,err_bad
    inc hl
    push hl
    dec hl
    dec hl
.trimend:
    dec hl
    ld a,(hl)
    cp 9
    jr z,.zero
    cp ' '
    jr nz,.map
.zero:
    ld (hl),0
    jr .trimend
.map:
    ld ix,headnames
.lookup:
    ld e,(ix+0)
    ld d,(ix+1)
    ld a,d
    or e
    jr z,.next
    ld hl,(hname)
    call samei
    jr z,.set
    inc ix
    inc ix
    inc ix
    inc ix
    jr .lookup
.set:
    ld l,(ix+2)
    ld h,(ix+3)
    ld a,(hl)
    inc hl
    or (hl)
    jr nz,.dup
    ld de,(hvalue)
    ld (hl),d
    dec hl
    ld (hl),e
.next:
    pop hl
    jp .header
.dup:
    pop hl
    jp err_bad
dispatch:
    ld hl,(hostval)
    ld a,h
    or l
    jp z,err_bad
    ld de,authority
    call samei
    jp nz,err_forbidden
    ld hl,(teval)
    ld a,h
    or l
    jr z,.len
    ld hl,(clval)
    ld a,h
    or l
    jp nz,err_bad
    jp err_length
.len:
    ld hl,(clval)
    ld a,h
    or l
    jr z,.route
    call parse_num
    jr nc,.lengthok
    ld a,(numoverflow)
    or a
    jp nz,err_oversize
    jp err_bad
.lengthok:
    ld (length32),hl
    ld (length32+2),de
.route:
    ld hl,(target)
    ld de,slash
    call samei
    jr nz,.api
    ld hl,slash
    call log_request
    ld a,(method)
    cp 'G'
    jp z,serve_ui
    cp 'H'
    jp z,serve_ui
    ld hl,allow_ui
    jp method_allowed
.api:
    ld de,(target)
    ld hl,listurl
    call iprefix
    ld a,1
    jr nc,.query
    ld de,(target)
    ld hl,fileurl
    call iprefix
    jr nc,.file_path
    ld de,(target)
    ld hl,dirurl
    call iprefix
    jp c,err_missing
    ld a,2
    jr .query
.file_path:
    xor a
.query:
    ld (resource),a
    ld hl,qpath
    call iprefix
    jp c,err_path
    ex de,hl
    call decode_path
    jp c,err_path
    ld a,(hl)
    or a
    jr z,.validated
    ex de,hl
    ld a,(resource)
    cp 1
    jr z,.cursor
    or a
    jp nz,err_bad
    ld a,(method)
    cp 'R'
    jp nz,err_bad
    ld hl,qname
    call iprefix
    jp c,err_bad
    ld (newnameval),de
    jr .validated
.cursor:
    ld hl,qcursor
    call iprefix
    jp c,err_bad
    ld (reqcursor),de
.validated:
    ld a,(multi_drive)
    or a
    jr z,.convert
    ld hl,(pathbuf)
    ld de,'/'
    sbc hl,de
    jp z,serve_drives
.convert:
    call path_to_dss
    jr nc,.validname
    ld a,(method)
    cp 'P'
    jp z,err_name
    cp 'C'
    jp z,err_name
    jp err_path
.validname:
    ld hl,root
    ld a,(multi_drive)
    or a
    jr z,.setroot
    ld a,(hl)
    ld hl,drive_letters
    ld bc,4
    cpir
    jp nz,err_missing
    ld hl,root
.setroot:
    call setcwd
    jp c,disk_error
    ld hl,diskpath
    call log_request
    ld a,(resource)
    cp 1
    jr z,.list
    cp 2
    jr z,.directory
    ld a,(method)
    cp 'G'
    jp z,serve_file
    cp 'H'
    jp z,serve_file
    cp 'C'
    jp z,err_method
    jr .authorize
.list:
    ld a,(method)
    cp 'G'
    jp z,serve_list
    ld hl,allow_list
    jp method_allowed
.directory:
    ld a,(method)
    cp 'C'
    jr z,.authorize
    cp 'D'
    jr z,.authorize
    ld hl,allow_dir
    jp method_allowed
.authorize:
    ld a,(readonly)
    or a
    jp nz,err_ro
    ld hl,(markval)
    ld de,one
    ld a,h
    or l
    jp z,err_forbidden
    call samei
    jp nz,err_forbidden
    ld de,(originval)
    ld a,d
    or e
    jr z,.marked
    ld hl,http
    call iprefix
    jp c,err_forbidden
    ld hl,authority
    call samei
    jp nz,err_forbidden
.marked:
    ld a,(method)
    cp 'P'
    jr z,.upload
    ld hl,(expectval)
    ld a,h
    or l
    jp nz,err_expect
    ld hl,(length32)
    ld de,(length32+2)
    ld a,h
    or l
    or d
    or e
    jp nz,err_bad
    ld hl,(available)
    ld a,h
    or l
    jp nz,err_bad
    ld a,(resource)
    cp 2
    jp z,serve_directory
    ld a,(method)
    cp 'D'
    jp z,serve_delete
    jp serve_rename
.upload:
    ld hl,(overwriteval)
    ld a,h
    or l
    jr z,.upload_length
    ld de,one
    call samei
    jp nz,err_bad
.upload_length:
    ld hl,(clval)
    ld a,h
    or l
    jp z,err_length
    ld hl,(expectval)
    ld a,h
    or l
    jr z,.put
    ld de,expect100
    call samei
    jp nz,err_expect
.put:
    jp serve_put

; Decode form query bytes with a separate, bounded destination. '&' ends
; the encoded field, even when a decoded filename itself contains '&'.
decode_path:
    ld de,pathbuf
.loop:
    ld a,(hl)
    or a
    jr z,.end
    cp '&'
    jr z,.end
    inc hl
    cp '%'
    jr nz,.plus
    ld a,(hl)
    call hexval
    ret c
    rlca
    rlca
    rlca
    rlca
    ld c,a
    inc hl
    ld a,(hl)
    call hexval
    ret c
    or c
    inc hl
    jr .emit
.plus:
    cp '+'
    jr nz,.emit
    ld a,' '
.emit:
    cp 32
    ret c
    cp 127
    jr z,.bad
    ld (de),a
    inc de
    ld a,d
    cp high (pathbuf+767)
    jr c,.loop
    ld a,e
    cp low (pathbuf+767)
    jr c,.loop
.bad: scf
    ret
.end:
    xor a
    ld (de),a
    ret
hexval:
    sub '0'
    ret c
    cp 10
    jr c,.ok
    or 32
    sub 39
    cp 10
    ret c
    cp 16
    ccf
    ret
.ok: or a
    ret

; Assemble headers in the owned page, then copy to the resident TX buffer.
; HL=status line suffix, DE=MIME, declared is 32-bit payload length.
response:
    ld (laststatus),hl
    push de,hl
    ld de,reshead
    ld hl,http11
    call append
    pop hl
    call append
    ld hl,ctype
    call append
    pop hl
    call append
    ld hl,cltext
    call append
    push de
    ld hl,(declared)
    ld de,(declared+2)
    call decimal
    pop de
    call append
    ld hl,ending
    call append
    ld hl,(extra)
    ld a,h
    or l
    call nz,append
    ld hl,crlf
    call copyz
    ld hl,reshead
    jp sendz
append:
    ld a,(hl)
    or a
    ret z
    ldi
    jr append
json_reply:
    push hl
    ld hl,listing
    call strlen
    ld (declared),bc
    ld hl,0
    ld (declared+2),hl
    pop hl
    ld de,json
    call response
    ret c
    ld a,(method)
    cp 'H'
    ret z
    ld hl,listing
    jp sendz
    macro errorentry label,status,reason
label: ld hl,status
    ld de,reason
    jp http_error
    endm
    errorentry err_bad,s400,e_bad
    errorentry err_name,s400,e_name
    errorentry err_path,s400,e_path
    errorentry err_forbidden,s403,e_forbid
    errorentry err_ro,s403,e_ro
    errorentry err_missing,s404,e_missing
    errorentry err_timeout,s408,e_time
    errorentry err_exists,s409,e_exists
    errorentry err_not_file,s409,e_not_file
    errorentry err_not_empty,s409,e_not_empty
    errorentry err_stale,s409,e_cursor
    errorentry err_length,s411,e_length
    errorentry err_oversize,s413,e_big
    errorentry err_uri,s414,e_uri
    errorentry err_expect,s417,e_expect
    errorentry err_largehead,s431,e_hdr
    errorentry err_io,s500,e_io
    errorentry err_space,s507,e_space
err_method:
    ld hl,allow
method_allowed:
    ld (extra),hl
    ld hl,s405
    ld de,e_method
http_error:
    push hl,de
    ld de,listing
    ld hl,json_error
    call append
    pop hl
    call append
    ld hl,quote_end
    call copyz
    pop hl
    jp json_reply
fields:
method: db 0
line_done: db 0
recv_polls: db 0
laststatus: dw 0
fieldcount: db 0
hostval: dw 0
clval: dw 0
markval: dw 0
overwriteval: dw 0
originval: dw 0
teval: dw 0
expectval: dw 0
encodingval: dw 0
etagval: dw 0
reqcursor: dw 0
newnameval: dw 0
extra: dw 0
length32: dd 0
fields_end:
target: dw 0
hname: dw 0
hvalue: dw 0
resource: db 0
head_end: dw 0
declared: dd 0
methods: db "GGET HHEAD PPUT RPATCH DDELETE CPOST ",0
version: db "HTTP/1.1",0
headnames: dw n_host,hostval,n_cl,clval,n_mark,markval,n_origin,originval,n_te,teval,n_expect,expectval,n_etag,etagval,n_encoding,encodingval,n_overwrite,overwriteval,0
n_host: db "host",0
n_cl: db "content-length",0
n_overwrite: db "x-sprinter-overwrite",0
n_mark: db "x-sprinter-request",0
n_origin: db "origin",0
n_te: db "transfer-encoding",0
n_expect: db "expect",0
n_encoding: db "accept-encoding",0
n_etag: db "if-none-match",0
slash: db "/",0
listurl: db "/api/list?",0
dirurl: db "/api/dir?",0
fileurl: db "/api/file?",0
qname: db "&name=",0
qpath: db "path=",0
qcursor: db "&cursor=",0
one: db "1",0
http: db "http://",0
expect100: db "100-continue",0
continue100: db "HTTP/1.1 100 Continue",13,10,13,10,0
http11: db "HTTP/1.1 ",0
ctype: db 13,10,"Content-Type: ",0
cltext: db 13,10,"Content-Length: ",0
ending: db 13,10,"Connection: close",13,10,"X-Content-Type-Options: nosniff",13,10,0
allow_ui: db "Cache-Control: no-store",13,10,"Allow: GET, HEAD",13,10,0
allow_list: db "Cache-Control: no-store",13,10,"Allow: GET",13,10,0
allow_dir: db "Cache-Control: no-store",13,10,"Allow: POST, DELETE",13,10,0
allow: db "Cache-Control: no-store",13,10,"Allow: GET, HEAD, PUT, PATCH, DELETE",13,10,0
no_store: db "Cache-Control: no-store",13,10,0
crlf: db 13,10,0
json: db "application/json",0
json_error: db '{"error":"',0
quote_end: db '"}',0
s200: db "200 OK",0
s201: db "201 Created",0
s400: db "400 Bad Request",0
s403: db "403 Forbidden",0
s404: db "404 Not Found",0
s405: db "405 Method Not Allowed",0
s408: db "408 Request Timeout",0
s409: db "409 Conflict",0
s411: db "411 Length Required",0
s413: db "413 Content Too Large",0
s414: db "414 URI Too Long",0
s417: db "417 Expectation Failed",0
s431: db "431 Request Header Fields Too Large",0
s500: db "500 Internal Server Error",0
s507: db "507 Insufficient Storage",0
e_bad: db "bad_request",0
e_name: db "invalid_name",0
e_path: db "invalid_path",0
e_forbid: db "forbidden",0
e_ro: db "read_only",0
e_missing: db "not_found",0
e_method: db "method",0
e_time: db "timeout",0
e_not_empty: db "dir_not_empty",0
e_not_file: db "not_file",0
e_exists: db "exists",0
e_cursor: db "stale_cursor",0
e_length: db "length_required",0
e_big: db "file_too_large",0
e_uri: db "uri_too_long",0
e_expect: db "expectation_failed",0
e_hdr: db "headers_too_large",0
e_io: db "disk_io",0
e_space: db "no_space",0
