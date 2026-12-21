# Review of the A and B change

> Base: main · round 1

## Views

### Module map: A and B
```d2
a: A {class: [service; new]}
b: B {class: database}
a -> b
```
- anchor a: function src/A.kt
- anchor b: file src/C.kt
- verdict a: as planned
- files ghost: src/nothing/**

## Findings

### F1: Run returns a constant
- anchor: line src/A.kt:40
- object: a.run
- real: maybe, it looks odd
Run always returns 1.

### F2: Something about B
- real: yes, B is empty
- unfixed: nothing happens
- fix: 1 line

## Published

### C1: module a
> A should not exist.
