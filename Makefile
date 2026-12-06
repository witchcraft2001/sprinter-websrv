SJASMPLUS ?= sjasmplus
RTL ?= ../../sprinter-rtl8019a
EL3 ?= ../../sprinter-3C509B
ESP ?= ../../sprinter_wifi/network
UI ?= web/dist/index.html
KITFLAGS = -Ibuild -I$(RTL)/src/include -I$(RTL)/src/lib
BUILD = build
SRCS = $(wildcard server/*.asm server/*.inc)
.PHONY: all test dist image run
all: $(BUILD)/WEBSRV.EXE
$(BUILD)/WEBSRV.EXE: $(SRCS) $(BUILD)/ui.inc $(RTL)/src/lib/libman13.asm $(RTL)/src/include/unet.inc
	@mkdir -p $(BUILD)
	$(SJASMPLUS) --nologo --fullpath $(KITFLAGS) --sym=$(BUILD)/websrv.sym --raw=$@ --cleanonerror server/websrv.asm
$(BUILD)/ui.inc: tools/ui.py FORCE
	python3 tools/ui.py "$(UI)"
test: all
	node tools/test-server.js "$(RTL)"
	node tools/test-rtl.js "$(RTL)"
dist: all
	python3 tools/package.py "$(RTL)" "$(EL3)" "$(ESP)"
image: dist
	mformat -C -i $(BUILD)/websrv.img -f 1440 ::
	unzip -Z1 $(BUILD)/WEBSRV.zip | while read name; do mcopy -o -i $(BUILD)/websrv.img "$(BUILD)/kit/$$name" :: || exit 1; done
MAME_DIR ?= ../../mame_images/mame_release_v306_25.05.2025
DSS_IMAGE ?= $(MAME_DIR)/IMG/sp_hdd_sys.chd
CARD ?= rtl
MAME_rtl = ../../mame-holub/sprinter
MAME_509b = ../../mame/mame
MAME_esp = ../../mame-holub/sprinter
MAME ?= $(MAME_$(CARD))
ISA_rtl = -isa0 rtl8019as
ISA_509b = -isa0 3c509b
ISA_esp = -isa0 sprinter_esp -isa0:sprinter_esp:esp esp8266_at,bios=at22
run: image
	@test -n "$(ISA_$(CARD))" || { echo "CARD must be rtl, 509b or esp"; exit 1; }
	@mkdir -p $(BUILD)/run
	@test -f $(BUILD)/run/system.chd || cp "$(DSS_IMAGE)" $(BUILD)/run/system.chd
	@test -f $(BUILD)/run/files.img || cp $(BUILD)/websrv.img $(BUILD)/run/files.img
	@unzip -Z1 $(BUILD)/WEBSRV.zip | while read name; do mcopy -o -i $(BUILD)/run/files.img "$(BUILD)/kit/$$name" :: || exit 1; done
	cd $(BUILD)/run && "$(abspath $(MAME))" sprinter -bios v3.06 -rompath "$(abspath $(MAME_DIR))/roms" -hard1 system.chd -beta:wd179x:1 35hd -flop2 files.img $(ISA_$(CARD)) $(MAME_ARGS)

.PHONY: FORCE
FORCE:

.PHONY: test-mame test-mame-drives
test-mame: image
	python3 tools/test-mame.py
test-mame-drives: image
	python3 tools/test-mame.py --drives
