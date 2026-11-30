-- Read activity state without changing missions or navigation.
local M = {}
-- extensions[name] invokes BeamNG's auto-loader. Never use it to probe state.
local function loaded(name)
  local source = rawget(_G, name)
  if type(source) == 'table' then return source end
  local registry = rawget(_G, 'extensions')
  if type(registry) == 'table' then
    source = rawget(registry, name)
    if type(source) == 'table' then return source end
  end
end
local function active(extension, method)
  local source = loaded(extension)
  local getter = source and rawget(source, method)
  if type(getter) ~= 'function' then return false end
  local ok, value = pcall(getter)
  return ok and value ~= nil and value ~= false and value ~= ''
end

function M.isActive()
  if active('gameplay_missions_missionManager', 'getForegroundMissionId') then return true end
  if active('career_modules_delivery_general', 'isDeliveryModeActive') then return true end
  if active('gameplay_freeformDelivery_freeformDelivery', 'isActive') then return true end
  local scenarios = loaded('scenario_scenarios')
  local getter = scenarios and rawget(scenarios, 'getScenario')
  if type(getter) == 'function' then
    local ok, scenario = pcall(getter)
    if ok and type(scenario) == 'table' and scenario.state == 'running' then return true end
  end
  return false
end
return M
