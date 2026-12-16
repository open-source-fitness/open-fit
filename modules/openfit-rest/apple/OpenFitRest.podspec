Pod::Spec.new do |s|
  s.name = 'OpenFitRest'
  s.version = '1.0.0'
  s.summary = 'OpenFit Live Activity launch actions'
  s.homepage = 'https://github.com/LibreLift/expo_suite'
  s.source = { :git => s.homepage + '.git' }
  s.license = 'GPL-3.0-only'
  s.author = 'OpenFit'
  s.platform = :ios, '16.4'
  s.swift_version = '5.9'
  s.static_framework = true
  s.source_files = '*.swift'
  s.dependency 'ExpoModulesCore'
end
