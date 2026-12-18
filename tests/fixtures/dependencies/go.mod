module example.com/fixture-demo

go 1.22

toolchain go1.22.1

// Block of direct and indirect requirements.
require (
    github.com/pkg/errors v0.9.1
    golang.org/x/text v0.14.0 // indirect
)

require example.com/single v1.2.3 // indirect

replace example.com/old => example.com/new v1.0.0

exclude example.com/bad v1.0.0 // indirect

retract (
    v1.0.0 // indirect
)
