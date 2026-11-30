export const description = `
Validation tests for various texture types in shaders.
`;

import { makeTestGroup } from '../../../../common/framework/test_group.js';
import { hasFeature } from '../../../../common/util/util.js';
import { kStorageTextureViewDimensions } from '../../../capability_info.js';
import {
  getTextureFormatType,
  isTextureFormatUsableAsStorageFormatInCreateShaderModule,
  kAllTextureFormats,
  kPossibleReadOnlyStorageTextureFormats,
} from '../../../format_info.js';
import { getPlainTypeInfo } from '../../../util/shader.js';
import {
  getTextureDimensionFromView,
  isStorageTextureFamilyType,
  kFormatlessStorageTextures,
  kStorageTextureFormatFamilies,
  kStorageTextureScalarTypes,
  storageTextureType,
} from '../../../util/texture/base.js';
import {
  kRepresentativeStorageTextureTypeParameters,
  skipIfStorageTextureReadAccessNotSupported,
} from '../../../util/texture.js';
import { kAccessModes } from '../../types.js';
import { UniqueFeaturesAndLimitsShaderValidationTest } from '../shader_validation_test.js';

export const g = makeTestGroup(UniqueFeaturesAndLimitsShaderValidationTest);

g.test('texel_formats')
  .desc('Test the shader value type returned by textureLoad for readable storage texel formats.')
  .params(u =>
    u
      .combine('format', kPossibleReadOnlyStorageTextureFormats)
      .beginSubcases()
      .combine('shaderScalarType', ['f32', 'u32', 'i32', 'bool', 'f16'] as const)
  )
  .beforeAllSubcases(t =>
    t.selectDeviceForStorageTextureFormatOrSkipTestCase([
      { format: t.params.format, access: 'read-only' },
    ])
  )
  .fn(t => {
    const { format, shaderScalarType } = t.params;
    skipIfStorageTextureReadAccessNotSupported(t, 'read');
    t.skipIfTextureFormatNotSupported(format);
    t.skipIfTextureFormatNotUsableWithStorageAccessMode('read-only', format);
    const validShaderScalarType = getPlainTypeInfo(getTextureFormatType(format));
    const shaderValueType = `vec4<${shaderScalarType}>`;
    const wgsl = `
    @group(0) @binding(0) var tex: texture_storage_2d<${format}, read>;
    @compute @workgroup_size(1) fn main() {
        let v : ${shaderValueType} = textureLoad(tex, vec2u(0));
        _ = v;
    }
`;
    t.expectCompileResult(validShaderScalarType === shaderScalarType, wgsl);
  });

g.test('texel_formats,formatless')
  .specURL('https://gpuweb.github.io/gpuweb/wgsl/#texture-storage')
  .desc('A formatless storage texture loads a vec4 of its declared component type.')
  .paramsSubcasesOnly(u =>
    u
      .combine('dimension', kStorageTextureViewDimensions)
      .combine('access', ['read', 'read_write'] as const)
      .combine('family', kStorageTextureScalarTypes)
      .combine('shaderScalarType', [...kStorageTextureScalarTypes, 'bool'] as const)
  )
  .fn(t => {
    const { dimension, access, family, shaderScalarType } = t.params;
    skipIfStorageTextureReadAccessNotSupported(t, access);
    const coordinates = {
      '1d': '0u',
      '2d': 'vec2u()',
      '3d': 'vec3u()',
    }[getTextureDimensionFromView(dimension)];
    const arrayIndex = dimension === '2d-array' ? ', 0u' : '';
    t.expectCompileResult(
      family === shaderScalarType,
      `
      @group(0) @binding(0) var tex: ${storageTextureType(dimension, family, access)};
      @compute @workgroup_size(1) fn main() {
        let value: vec4<${shaderScalarType}> = textureLoad(tex, ${coordinates}${arrayIndex});
        _ = value;
      }
      `
    );
  });

g.test('texel_formats,as_value')
  .desc('Test that texel format cannot be used as value')
  .fn(t => {
    const wgsl = `
    @compute @workgroup_size(1) fn main() {
        var i = rgba8unorm;
    }
`;
    t.expectCompileResult(false, wgsl);
  });

const kValidTextureSampledTypes = ['f32', 'i32', 'u32'];

g.test('sampled_texture_types')
  .desc(
    `Test that for texture_xx<T>
- The sampled type T must be f32, i32, or u32
`
  )
  .params(u =>
    u
      .combine('textureType', ['texture_2d', 'texture_multisampled_2d'])
      .beginSubcases()
      .combine('sampledType', [
        ...kValidTextureSampledTypes,
        'bool',
        'vec2',
        'mat2x2',
        '1.0',
        '1',
        '1u',
      ] as const)
      .combine('comma', ['', ','] as const)
  )
  .fn(t => {
    const { textureType, sampledType, comma } = t.params;
    const wgsl = `@group(0) @binding(0) var tex: ${textureType}<${sampledType}${comma}>;`;
    t.expectCompileResult(kValidTextureSampledTypes.includes(sampledType), wgsl);
  });

g.test('external_sampled_texture_types')
  .desc(
    `Test that texture_external compiles and cannot specify address space
`
  )
  .fn(t => {
    t.expectCompileResult(true, `@group(0) @binding(0) var tex: texture_external;`);
    t.expectCompileResult(false, `@group(0) @binding(0) var<private> tex: texture_external;`);
  });

const kStorageTextureComponentTypes = [
  ...kStorageTextureScalarTypes,
  'bool',
  'f16',
  'vec2f',
  'vec4u',
  'mat2x2f',
  'array<u32, 4>',
];

g.test('storage_texture_types')
  .specURL('https://gpuweb.github.io/gpuweb/wgsl/#texture-storage')
  .desc(
    `For texture_storage_xx<FormatOrFamily, Access>:
- FormatOrFamily must be a storage texel format or a type resolving to f32, i32, or u32.
- Access must be a WGSL access mode. WebGPU family names and access spellings are not WGSL arguments.
- Format/access compatibility is checked at pipeline creation, not shader creation.
- Read and read_write access require the existing WGSL language feature for either declaration form.
- Formatless declarations and function parameters do not require a device feature or a WGSL directive.
`
  )
  .params(u =>
    u
      .combine('formatOrFamily', [
        ...kAllTextureFormats,
        ...kStorageTextureComponentTypes,
        ...kStorageTextureFormatFamilies,
        '42',
        'rgba8unorm_srgb',
      ])
      .expand('formatlessFeature', ({ formatOrFamily }) =>
        isStorageTextureFamilyType(formatOrFamily) ? [false, true] : [false]
      )
      .beginSubcases()
      .combine('dimension', kStorageTextureViewDimensions)
      .expand('access', ({ formatOrFamily }) =>
        formatOrFamily === 'rgba8unorm' || formatOrFamily === 'f32'
          ? [...kAccessModes, 'storage', 'read_only', 'write-only']
          : [...kAccessModes, 'storage']
      )
      .expand('alias', ({ formatOrFamily }) =>
        kStorageTextureComponentTypes.includes(formatOrFamily) ? [false, true] : [false]
      )
      .combine('comma', ['', ','] as const)
  )
  .beforeAllSubcases(t => {
    if (t.params.formatlessFeature) t.selectDeviceOrSkipTestCase(kFormatlessStorageTextures);
    if (t.params.formatOrFamily === 'f16') t.selectDeviceOrSkipTestCase('shader-f16');
  })
  .fn(t => {
    const { formatOrFamily, formatlessFeature, dimension, access, alias, comma } = t.params;
    const format = kAllTextureFormats.find(candidate => candidate === formatOrFamily);
    const isFormatless = isStorageTextureFamilyType(formatOrFamily);
    const validParameter =
      isFormatless ||
      (format !== undefined &&
        isTextureFormatUsableAsStorageFormatInCreateShaderModule(t.device.features, format));
    if (validParameter) {
      skipIfStorageTextureReadAccessNotSupported(t, access);
    }
    const valid = validParameter && kAccessModes.some(mode => mode === access);
    const type = storageTextureType(
      dimension,
      alias ? 'Component' : formatOrFamily,
      access + comma
    );
    const functionUse =
      valid && isFormatless
        ? `
       fn dimensions(value: ${type}) { _ = textureDimensions(value); }
       @compute @workgroup_size(1) fn main() { dimensions(tex); }
       `
        : '';
    if (isFormatless) {
      t.expect(hasFeature(t.device.features, kFormatlessStorageTextures) === formatlessFeature);
    }
    t.expectCompileResult(
      valid,
      `
     ${formatOrFamily === 'f16' ? 'enable f16;' : ''}
     ${alias ? `alias Component = ${formatOrFamily};` : ''}
     @group(0) @binding(0) var tex: ${type};
     ${functionUse}
     `
    );
  });

g.test('storage_texture_types,missing_access')
  .specURL('https://gpuweb.github.io/gpuweb/wgsl/#texture-storage')
  .desc('A storage texture declaration requires an access mode.')
  .paramsSubcasesOnly(u => u.combine('formatOrFamily', ['r32float', 'f32'] as const))
  .fn(t => {
    t.expectCompileResult(
      false,
      `@group(0) @binding(0) var tex: texture_storage_2d<${t.params.formatOrFamily}>;`
    );
  });

g.test('storage_texture_types,vertex_static_use')
  .specURL('https://gpuweb.github.io/gpuweb/wgsl/#shader-interface')
  .desc('Only read-only storage textures may be statically accessed by a vertex entry point.')
  .paramsSubcasesOnly(u =>
    u
      .combine('formatOrFamily', kRepresentativeStorageTextureTypeParameters)
      .combine('dimension', kStorageTextureViewDimensions)
      .combine('access', kAccessModes)
      .combine('vertexUsesTexture', [false, true])
  )
  .fn(t => {
    const { formatOrFamily, dimension, access, vertexUsesTexture } = t.params;
    skipIfStorageTextureReadAccessNotSupported(t, access);
    t.expectCompileResult(
      !vertexUsesTexture || access === 'read',
      `
     @group(0) @binding(0) var tex: ${storageTextureType(dimension, formatOrFamily, access)};
     fn use_texture() { _ = tex; }
     @vertex fn vs() -> @builtin(position) vec4f {
       ${vertexUsesTexture ? 'use_texture();' : ''}
       return vec4f();
     }
     @fragment fn fs() { use_texture(); }
     `
    );
  });

g.test('depth_texture_types')
  .desc(
    `Test that for texture_depth_xx
- must not specify an address space
`
  )
  .params(u =>
    u.combine('textureType', [
      'texture_depth_2d',
      'texture_depth_2d_array',
      'texture_depth_cube',
      'texture_depth_cube_array',
    ])
  )
  .fn(t => {
    const { textureType } = t.params;
    t.expectCompileResult(true, `@group(0) @binding(0) var t: ${textureType};`);
    t.expectCompileResult(false, `@group(0) @binding(0) var<private> t: ${textureType};`);
    t.expectCompileResult(false, `@group(0) @binding(0) var<storage, read> t: ${textureType};`);
  });

g.test('sampler_types')
  .desc(
    `Test that for sampler and sampler_comparison
- cannot specify address space
- cannot be declared in WGSL function scope
`
  )
  .params(u => u.combine('samplerType', ['sampler', 'sampler_comparison']))
  .fn(t => {
    const { samplerType } = t.params;
    t.expectCompileResult(true, `@group(0) @binding(0) var s: ${samplerType};`);
    t.expectCompileResult(false, `@group(0) @binding(0) var<private> s: ${samplerType};`);
    t.expectCompileResult(
      false,
      `
      @compute @workgroup_size(1) fn main() {
        var s: ${samplerType};
      }
    `
    );
  });
