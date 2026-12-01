import gql from 'graphql-tag';

export const uploadTypeDefs = gql`
  "Response object for a pre-signed URL request."
  type PresignedUrl {
    "The URL to use for uploading the file."
    uploadUrl: String!
    "The final public URL of the file after upload."
    fileUrl: String!
  }

  extend type Mutation {
    "Creates a pre-signed URL for a file upload."
    createPresignedUploadUrl(
      fileType: String!
      "File size in bytes. When sent it is signed into the link, so the upload cannot be larger. Max 10 MB for images, 200 MB for video."
      size: Int
    ): PresignedUrl!
  }
`;
