import { Herb } from '@herb-tools/node-wasm'
import { beforeAll, describe, it, expect } from 'vitest'
import { StimulusDataValueValidRule } from '../../src/rules/stimulus-data-value-valid.js'

import type { Project } from 'stimulus-parser'

describe('StimulusDataValueValidRule', () => {
  const herb = Herb
  const rule = new StimulusDataValueValidRule()

  beforeAll(async () => {
    await Herb.load()
  })

  const parseAndCheck = (html: string, stimulusProject?: Project) => {
    const result = herb.parse(html)
    return rule.check(result, { stimulusProject })
  }

  describe('valid value attributes', () => {
    it('should not report offenses for valid value attributes', () => {
      const html = '<div data-controller="hello" data-hello-name-value="World"></div>'
      const mockProject = {
        registeredControllers: [
          {
            identifier: 'hello',
            controllerDefinition: {
              values: [{ name: 'name', type: 'String' }]
            }
          }
        ]
      } as Project

      const offenses = parseAndCheck(html, mockProject)
      expect(offenses).toHaveLength(0)
    })

    it('should handle JSON value types correctly', () => {
      const html = `
        <div data-controller="hello"
             data-hello-count-value="42"
             data-hello-active-value="true"
             data-hello-items-value='["a", "b"]'
             data-hello-config-value='{"key": "value"}'>
        </div>
      `
      const mockProject = {
        registeredControllers: [
          {
            identifier: 'hello',
            controllerDefinition: {
              values: [
                { name: 'count', type: 'Number' },
                { name: 'active', type: 'Boolean' },
                { name: 'items', type: 'Array' },
                { name: 'config', type: 'Object' }
              ]
            }
          }
        ]
      } as Project

      const offenses = parseAndCheck(html, mockProject)
      expect(offenses).toHaveLength(0)
    })
  })

  describe('unknown controller', () => {
    it('should report unknown controller in value attribute', () => {
      const html = '<div data-unknown-name-value="World"></div>'
      const mockProject = {
        registeredControllers: [
          {
            identifier: 'hello',
            controllerDefinition: {
              values: [{ name: 'name', type: 'String' }]
            }
          }
        ]
      } as Project

      const offenses = parseAndCheck(html, mockProject)
      expect(offenses).toHaveLength(1)
      expect(offenses[0].message).toBe("Unknown Stimulus controller `unknown` in value attribute. Make sure the controller is defined in your project.")
    })
  })

  describe('invalid value names', () => {
    it('should report camelCase value names', () => {
      const html = '<div data-controller="hello" data-hello-userName-value="World"></div>'
      const mockProject = {
        registeredControllers: [
          {
            identifier: 'hello',
            controllerDefinition: {
              values: [{ name: 'userName', type: 'String' }]
            }
          }
        ]
      } as Project

      const offenses = parseAndCheck(html, mockProject)
      expect(offenses).toHaveLength(1)
      expect(offenses[0].message).toBe('Unknown value `username` on controller `hello`. Did you mean `user-name`?')
    })

    it('should report PascalCase value names', () => {
      const html = '<div data-controller="hello" data-hello-UserName-value="World"></div>'

      const offenses = parseAndCheck(html)
      expect(offenses).toHaveLength(1)
      expect(offenses[0].message).toBe('Unknown Stimulus controller `hello` in value attribute. Make sure the controller is defined in your project.')
    })
  })

  describe('unknown values', () => {
    it('should report unknown value on controller', () => {
      const html = '<div data-controller="hello" data-hello-unknown-value="World"></div>'
      const mockProject = {
        registeredControllers: [
          {
            identifier: 'hello',
            controllerDefinition: {
              values: [{ name: 'name', type: 'String' }]
            }
          }
        ]
      } as Project

      const offenses = parseAndCheck(html, mockProject)
      expect(offenses).toHaveLength(1)
      expect(offenses[0].message).toBe("Unknown value `unknown` on controller `hello`.")
    })

    it('should suggest similar value names', () => {
      const html = '<div data-controller="hello" data-hello-nam-value="World"></div>'
      const mockProject = {
        registeredControllers: [
          {
            identifier: 'hello',
            controllerDefinition: {
              values: [{ name: 'name', type: 'String' }]
            }
          }
        ]
      } as Project

      const offenses = parseAndCheck(html, mockProject)
      expect(offenses).toHaveLength(1)
      expect(offenses[0].message).toBe('Unknown value `nam` on controller `hello`. Did you mean `name`?')
    })
  })

  describe('names with more than one word', () => {
    it('should not report values with more than one word', () => {
      const html = '<div data-controller="hello" data-hello-user-name-value="Ada"></div>'
      const mockProject = {
        registeredControllers: [
          { identifier: 'hello', controllerDefinition: { values: [{ name: 'userName', type: 'String' }] } }
        ]
      } as Project

      expect(parseAndCheck(html, mockProject)).toHaveLength(0)
    })

    it('should not report values on controllers with a hyphen in the identifier', () => {
      const html = `
        <div data-controller="date-picker" data-date-picker-first-day-value="monday"></div>
        <div data-controller="admin--menu" data-admin--menu-label-value="Menu"></div>
      `
      const mockProject = {
        registeredControllers: [
          { identifier: 'date-picker', controllerDefinition: { values: [{ name: 'firstDay', type: 'String' }] } },
          { identifier: 'admin--menu', controllerDefinition: { values: [{ name: 'label', type: 'String' }] } }
        ]
      } as Project

      expect(parseAndCheck(html, mockProject)).toHaveLength(0)
    })

    it('should pick the controller that defines the value when more than one identifier fits', () => {
      const html = `
        <div data-controller="list" data-list-item-count-value="three"></div>
        <div data-controller="list-item" data-list-item-label-value="Item"></div>
      `
      const mockProject = {
        registeredControllers: [
          { identifier: 'list', controllerDefinition: { values: [{ name: 'itemCount', type: 'String' }] } },
          { identifier: 'list-item', controllerDefinition: { values: [{ name: 'label', type: 'String' }] } }
        ]
      } as Project

      expect(parseAndCheck(html, mockProject)).toHaveLength(0)
    })

    it('should report unknown values on controllers with a hyphen in the identifier', () => {
      const html = '<div data-controller="date-picker" data-date-picker-first-dya-value="monday"></div>'
      const mockProject = {
        registeredControllers: [
          { identifier: 'date-picker', controllerDefinition: { values: [{ name: 'firstDay', type: 'String' }] } }
        ]
      } as Project

      const offenses = parseAndCheck(html, mockProject)
      expect(offenses).toHaveLength(1)
      expect(offenses[0].message).toBe('Unknown value `first-dya` on controller `date-picker`. Did you mean `first-day`?')
    })
  })

  describe('value names that fit more than one controller', () => {
    const mockProject = {
      registeredControllers: [
        { identifier: 'list', controllerDefinition: { values: [{ name: 'itemCount', type: 'String' }] } },
        { identifier: 'list-item', controllerDefinition: { values: [{ name: 'count', type: 'Number' }, { name: 'label', type: 'String' }] } }
      ]
    } as Project

    it('should prefer the controller on the element when both define the value', () => {
      const html = `
        <div data-controller="list" data-list-item-count-value="three"></div>
        <div data-controller="  other
          list  " data-list-item-count-value="three"></div>
        <div data-controller="list-item" data-list-item-count-value="3"></div>
      `

      expect(parseAndCheck(html, mockProject)).toHaveLength(0)
    })

    it('should use the longest identifier when both controllers are on the element', () => {
      const html = '<div data-controller="list list-item" data-list-item-count-value="three"></div>'

      const offenses = parseAndCheck(html, mockProject)
      expect(offenses).toHaveLength(1)
      expect(offenses[0].message).toBe('Value `count` on controller `list-item` expects type `Number` but received `String`.')
    })

    it('should use the longest identifier when the controllers on the element are not known', () => {
      const html = `
        <div data-list-item-count-value="three"></div>
        <div data-controller="list <%= controllers %>" data-list-item-count-value="three"></div>
      `

      const offenses = parseAndCheck(html, mockProject)
      expect(offenses.map(offense => offense.message)).toEqual([
        'Value `count` on controller `list-item` expects type `Number` but received `String`.',
        'Value `count` on controller `list-item` expects type `Number` but received `String`.'
      ])
    })

    it('should pick another controller that defines the value when the one on the element does not', () => {
      const html = '<div data-controller="list" data-list-item-label-value="Item"></div>'

      expect(parseAndCheck(html, mockProject)).toHaveLength(0)
    })

    it('should report unknown values on the controller on the element', () => {
      const html = '<div data-controller="list" data-list-item-cuont-value="three"></div>'

      const offenses = parseAndCheck(html, mockProject)
      expect(offenses).toHaveLength(1)
      expect(offenses[0].message).toBe('Unknown value `item-cuont` on controller `list`. Did you mean `item-count`?')
    })
  })

  describe('type validation', () => {
    it('should report type mismatches', () => {
      const html = '<div data-controller="hello" data-hello-count-value="not-a-number"></div>'
      const mockProject = {
        registeredControllers: [
          {
            identifier: 'hello',
            controllerDefinition: {
              values: [{ name: 'count', type: 'Number' }]
            }
          }
        ]
      } as Project

      const offenses = parseAndCheck(html, mockProject)
      expect(offenses).toHaveLength(1)
      expect(offenses[0].message).toBe('Value `count` on controller `hello` expects type `Number` but received `String`.')
    })

    it('should report boolean type mismatches', () => {
      const html = '<div data-controller="hello" data-hello-active-value="yes"></div>'
      const mockProject = {
        registeredControllers: [
          {
            identifier: 'hello',
            controllerDefinition: {
              values: [{ name: 'active', type: 'Boolean' }]
            }
          }
        ]
      } as Project

      const offenses = parseAndCheck(html, mockProject)
      expect(offenses).toHaveLength(1)
      expect(offenses[0].message).toBe('Value `active` on controller `hello` expects type `Boolean` but received `String`.')
    })

    it('should report array type mismatches', () => {
      const html = '<div data-controller="hello" data-hello-items-value="not-an-array"></div>'
      const mockProject = {
        registeredControllers: [
          {
            identifier: 'hello',
            controllerDefinition: {
              values: [{ name: 'items', type: 'Array' }]
            }
          }
        ]
      } as Project

      const offenses = parseAndCheck(html, mockProject)
      expect(offenses).toHaveLength(1)
      expect(offenses[0].message).toBe('Value `items` on controller `hello` expects type `Array` but received `String`.')
    })
  })

  describe('dynamic content', () => {
    it('should ignore ERB content in value attributes', () => {
      const html = '<div data-controller="hello" data-hello-name-value="<%= @name %>"></div>'

      const offenses = parseAndCheck(html)
      expect(offenses).toHaveLength(0)
    })
  })

  describe('edge cases', () => {
    it('should handle empty value attributes', () => {
      const html = '<div data-controller="hello" data-hello-name-value=""></div>'
      const mockProject = {
        registeredControllers: [
          {
            identifier: 'hello',
            controllerDefinition: {
              values: [{ name: 'name', type: 'String' }]
            }
          }
        ]
      } as Project

      const offenses = parseAndCheck(html, mockProject)
      expect(offenses).toHaveLength(0)
    })

    it('should handle controllers without values defined', () => {
      const html = '<div data-controller="hello" data-hello-name-value="World"></div>'
      const mockProject = {
        registeredControllers: [
          {
            identifier: 'hello',
            controllerDefinition: {
              values: undefined
            }
          }
        ]
      } as unknown as Project

      const offenses = parseAndCheck(html, mockProject)
      expect(offenses).toHaveLength(0)
    })
  })
})
