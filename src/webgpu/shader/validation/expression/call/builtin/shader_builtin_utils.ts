import { keysOf } from '../../../../../../common/util/data_tables.js';
import { assert } from '../../../../../../common/util/util.js';
import { kStorageTextureViewDimensions } from '../../../../../capability_info.js';
import type { GPUTestBase } from '../../../../../gpu_test.js';
import { Type, scalarTypeOf } from '../../../../../util/conversion.js';
import {
  kStorageTextureScalarTypes,
  storageTextureType,
} from '../../../../../util/texture/base.js';
import { skipIfStorageTextureReadAccessNotSupported } from '../../../../../util/texture.js';

/**
 * Use to test that certain WGSL builtins are only available in the fragment stage.
 * Create WGSL that defines a function "foo" and its required variables that uses
 * the builtin being tested. Append it to these code strings then compile. It should
 * succeed or fail based on the value `expectSuccess`.
 *
 * See ./textureSample.spec.ts was one example
 */
export const kEntryPointsToValidateFragmentOnlyBuiltins = {
  none: {
    expectSuccess: true,
    code: ``,
  },
  fragment: {
    expectSuccess: true,
    code: `
      @fragment
      fn main() {
        foo();
      }
    `,
  },
  vertex: {
    expectSuccess: false,
    code: `
      @vertex
      fn main() -> @builtin(position) vec4f {
        foo();
        return vec4f();
      }
    `,
  },
  compute: {
    expectSuccess: false,
    code: `
      @compute @workgroup_size(1)
      fn main() {
        foo();
      }
    `,
  },
  fragment_and_compute: {
    expectSuccess: false,
    code: `
      @fragment
      fn main1() {
        foo();
      }

      @compute @workgroup_size(1)
      fn main2() {
        foo();
      }
    `,
  },
  compute_without_call: {
    expectSuccess: true,
    code: `
      @compute @workgroup_size(1)
      fn main() {
      }
    `,
  },
};

const kCommonTexelTypes = [Type.vec4f, Type.vec4i, Type.vec4u];
const kDepthTexelTypes = [Type.f32];
const kExternalTexelTypes = [Type.vec4f];

type TextureTypeInfo = {
  texelTypes: Type[];
  noSuffix?: boolean;
};

type TextureInfos = { [key: string]: TextureTypeInfo };

const kCommonTextureTypes: TextureInfos = {
  texture_1d: { texelTypes: kCommonTexelTypes },
  texture_2d: { texelTypes: kCommonTexelTypes },
  texture_2d_array: { texelTypes: kCommonTexelTypes },
  texture_3d: { texelTypes: kCommonTexelTypes },
  texture_cube: { texelTypes: kCommonTexelTypes },
  texture_cube_array: { texelTypes: kCommonTexelTypes },
  texture_multisampled_2d: { texelTypes: kCommonTexelTypes },
} as const;

const kDepthTextureTypes: TextureInfos = {
  texture_depth_2d: { texelTypes: kDepthTexelTypes, noSuffix: true },
  texture_depth_2d_array: { texelTypes: kDepthTexelTypes, noSuffix: true },
  texture_depth_cube: { texelTypes: kDepthTexelTypes, noSuffix: true },
  texture_depth_cube_array: { texelTypes: kDepthTexelTypes, noSuffix: true },
  texture_depth_multisampled_2d: { texelTypes: kDepthTexelTypes, noSuffix: true },
} as const;

export const kNonStorageTextureTypeInfo: TextureInfos = {
  ...kCommonTextureTypes,
  ...kDepthTextureTypes,
  texture_external: { texelTypes: kExternalTexelTypes, noSuffix: true },
} as const;

export const kNonStorageTextureTypes = keysOf(kNonStorageTextureTypeInfo);
export type NonStorageTextureType = (typeof kNonStorageTextureTypes)[number];

/**
 * @returns the WGSL needed to define a texture based on a textureType (eg: 'texture_2d')
 * and a texelType (eg: Type.vec4f) which would return `texture_2d<f32>`
 */
export function getNonStorageTextureTypeWGSL(textureType: NonStorageTextureType, texelType: Type) {
  const info = kNonStorageTextureTypeInfo[textureType];
  return info.noSuffix ? textureType : `${textureType}<${scalarTypeOf(texelType)}>`;
}

const kTestStorageTextureTypeParameters = ['rgba8unorm', 'r32uint', ...kStorageTextureScalarTypes];

export const kTestTextureTypes = [
  'texture_1d<f32>',
  'texture_1d<u32>',
  'texture_2d<f32>',
  'texture_2d<u32>',
  'texture_2d_array<f32>',
  'texture_2d_array<u32>',
  'texture_3d<f32>',
  'texture_3d<u32>',
  'texture_cube<f32>',
  'texture_cube<u32>',
  'texture_cube_array<f32>',
  'texture_cube_array<u32>',
  'texture_multisampled_2d<f32>',
  'texture_multisampled_2d<u32>',
  'texture_depth_multisampled_2d',
  'texture_external',
  // Use write access so texture-kind checks do not depend on the read-access language feature.
  ...kStorageTextureViewDimensions.flatMap(dimension =>
    kTestStorageTextureTypeParameters.map(parameter =>
      storageTextureType(dimension, parameter, 'write')
    )
  ),
  'texture_depth_2d',
  'texture_depth_2d_array',
  'texture_depth_cube',
  'texture_depth_cube_array',
] as const;

const kTextureTypeParameterToType: { [key: string]: Type } = {
  f32: Type.vec4f,
  i32: Type.vec4i,
  u32: Type.vec4u,
  rgba8unorm: Type.vec4f,
  r32uint: Type.vec4u,
};

/** Checks the read-access language feature for a generated storage texture type. */
export function skipIfTestTextureReadAccessNotSupported(t: GPUTestBase, textureType: string) {
  const match = /^texture_storage_\w+<[^,]+, (read|read_write)>$/.exec(textureType);
  if (match) {
    skipIfStorageTextureReadAccessNotSupported(t, match[1]);
  }
}

/** @returns the base type and sample type for kTestTextureTypes */
export function getSampleAndBaseTextureTypeForTextureType(
  textureType: (typeof kTestTextureTypes)[number]
): [string, Type] {
  const match = /^(.*?)<(.*?)>/.exec(textureType);
  const sampleType = match ? kTextureTypeParameterToType[match[2].split(',')[0]] : Type.vec4f;
  assert(!!sampleType);
  return [match ? match[1] : textureType, sampleType];
}
