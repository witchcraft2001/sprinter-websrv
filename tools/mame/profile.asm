    org #8080
    db "EXE",1
    dw 128,0,0,0,0,0,start,start,#bff0
    ds 106
start:
    ld hl,net
    ld bc,#0246
    rst 16
    ld hl,ip
    ld bc,#0246
    rst 16
    ld hl,hw
    ld bc,#0246
    rst 16
    ld hl,fw
    ld bc,#0246
    rst 16
    ld hl,flow
    ld bc,#0246
    rst 16
    ld bc,#0041
    rst 16
net: db "NET=WIFI",0
ip: db "NET_IP=127.0.0.1",0
hw: db "NET_ESP_HW=0/#3E8",0
fw: db "NET_ESP_FW=2.2.2",0
flow: db "NET_ESP_FLOW=0",0
