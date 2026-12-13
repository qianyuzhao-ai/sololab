Pod::Spec.new do |s|
  s.name           = 'SoloLabLiveActivity'
  s.version        = '0.1.0'
  s.summary        = 'SoloLab iOS ActivityKit & Dynamic Island native bridge'
  s.description    = 'ActivityKit bridge for SoloLab Coding Agent Live Activities and Push-to-Start tokens.'
  s.author         = 'SoloLab'
  s.homepage       = 'https://github.com/sololab/sololab'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  s.source_files = '**/*.{h,m,mm,swift,hpp,cpp}'
end
