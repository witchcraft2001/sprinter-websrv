-- Boot the test disk via the real keyboard on the reference DSS/Flex image.
local machine = manager.machine
local keys = {}
for tag, port in pairs(machine.ioport.ports) do
    if tag:find("^:kbd:") then
        for name, key in pairs(port.fields) do keys[name] = key end
    end
end
local function frames(n)
    for _ = 1, n do coroutine.yield() end
end
local function press(name)
    local key = assert(keys[name], name)
    key:set_value(1)
    frames(3)
    key:set_value(0)
    frames(3)
end
local function command(s)
    for ch in s:gmatch(".") do
        if ch == ":" then
            keys["Left Shift"]:set_value(1)
            frames(3)
            press(";")
            keys["Left Shift"]:set_value(0)
            frames(3)
        else
            press(ch == " " and "Space" or ch:upper())
        end
    end
    press("Enter")
    frames(80)
end
local sequence = coroutine.create(function()
    frames(800)
    press("F10")
    frames(20)
    press("Cursor Left")
    press("Enter")
    frames(90)
    command([[b:\profile.exe]])
    command([[b:\websrv.exe -net esp -port 18082 -root b:\pub]])
    frames(6200)
    press("Esc")
    frames(200)
    machine:exit()
end)
emu.register_frame_done(function()
    if coroutine.status(sequence) ~= "dead" then
        local ok, msg = coroutine.resume(sequence)
        if not ok then print(msg) machine:exit() end
    end
end)
