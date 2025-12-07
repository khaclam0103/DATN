import argparse
import os
import shutil

import cv2
import numpy as np
import torch
from torchvision import transforms

from face_detection.scrfd.detector import SCRFD
from face_detection.yolov5_face.detector import Yolov5Face
from face_recognition.arcface.model import iresnet_inference
from face_recognition.arcface.utils import read_features

# Check if CUDA is available and set the device accordingly
device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

# Initialize the face detector (Choose one of the detectors)
# detector = Yolov5Face(model_file="face_detection/yolov5_face/weights/yolov5n-face.pt")
detector = SCRFD(model_file="face_detection/scrfd/weights/scrfd_2.5g_bnkps.onnx")

# Initialize the face recognizer
recognizer = iresnet_inference(
    model_name="r100", path="face_recognition/arcface/weights/arcface_r100.pth", device=device
)


@torch.no_grad()
def get_feature(face_image):
    """
    Extract facial features from an image using the face recognition model.

    Args:
        face_image (numpy.ndarray): Input facial image.

    Returns:
        numpy.ndarray: Extracted facial features.
    """
    # Define a series of image preprocessing steps
    face_preprocess = transforms.Compose(
        [
            transforms.ToTensor(),
            transforms.Resize((112, 112)),
            transforms.Normalize(mean=[0.5, 0.5, 0.5], std=[0.5, 0.5, 0.5]),
        ]
    )

    # Convert the image to RGB format
    face_image = cv2.cvtColor(face_image, cv2.COLOR_BGR2RGB)

    # Apply the defined preprocessing to the image
    face_image = face_preprocess(face_image).unsqueeze(0).to(device)

    # Use the model to obtain facial features
    emb_img_face = recognizer(face_image)[0].cpu().numpy()

    # Normalize the features
    images_emb = emb_img_face / np.linalg.norm(emb_img_face)
    return images_emb


def add_persons(backup_dir="./datasets/backup", add_persons_dir="./datasets/new_persons", faces_save_dir="./datasets/data/", features_path="./datasets/face_features/feature", reset_cache=False, progress_callback=None, specific_student=None):
    """
    Add a new person to the face recognition database.

    Args:
        backup_dir (str): Directory to save backup data.
        add_persons_dir (str): Directory containing images of the new person.
        faces_save_dir (str): Directory to save the extracted faces.
        features_path (str): Path to save face features.
        reset_cache (bool): Whether to reset the feature cache and reprocess backup data.
        progress_callback (callable): Callback function to report progress (receives dict with step, total_steps, message, percent)
        specific_student (str): If provided, only process this specific student code
    """
    import time
    start_time = time.time()

    # Xóa cache nếu được yêu cầu
    if reset_cache and os.path.exists(features_path + '.npz'):
        os.remove(features_path + '.npz')
        print("Đã xóa cache features!")
        if progress_callback:
            progress_callback({
                'step': 1,
                'total_steps': 5,
                'message': 'Đã xóa cache features cũ',
                'percent': 5
            })

    # Kiểm tra và xử lý dữ liệu từ thư mục backup
    if reset_cache and os.path.exists(backup_dir) and os.listdir(backup_dir):
        print("Đang xử lý lại dữ liệu từ backup...")
        if progress_callback:
            progress_callback({
                'step': 1,
                'total_steps': 5,
                'message': 'Đang xử lý dữ liệu từ backup...',
                'percent': 10
            })
        # Di chuyển dữ liệu từ backup về thư mục add_persons
        for item in os.listdir(backup_dir):
            src_path = os.path.join(backup_dir, item)
            dst_path = os.path.join(add_persons_dir, item)
            if os.path.exists(dst_path):
                shutil.rmtree(dst_path)
            shutil.copytree(src_path, dst_path)

    # Đếm tổng số người và ảnh
    person_list = [p for p in os.listdir(add_persons_dir) if os.path.isdir(os.path.join(add_persons_dir, p))]

    # Nếu chỉ training cho một sinh viên cụ thể
    if specific_student:
        person_list = [p for p in person_list if p == specific_student]
        if not person_list:
            print(f"Không tìm thấy thư mục cho sinh viên {specific_student}")
            return False

    total_persons = len(person_list)
    total_images = 0
    for person in person_list:
        person_path = os.path.join(add_persons_dir, person)
        total_images += len([f for f in os.listdir(person_path) if f.lower().endswith(('.jpg', '.jpeg', '.png'))])

    if progress_callback:
        progress_callback({
            'step': 2,
            'total_steps': 5,
            'message': f'Bắt đầu xử lý {total_persons} người với {total_images} ảnh',
            'percent': 20
        })

    # Initialize lists to store names and features of added images
    images_name = []
    images_emb = []

    processed_images = 0

    # Read the folder with images of the new person, extract faces, and save them
    for person_idx, name_person in enumerate(person_list):
        person_image_path = os.path.join(add_persons_dir, name_person)

        # Create a directory to save the faces of the person
        person_face_path = os.path.join(faces_save_dir, name_person)
        os.makedirs(person_face_path, exist_ok=True)

        for image_name in os.listdir(person_image_path):
            if image_name.endswith(("png", "jpg", "jpeg")):
                input_image = cv2.imread(os.path.join(person_image_path, image_name))

                # Detect faces and landmarks using the face detector
                bboxes, landmarks = detector.detect(image=input_image)

                # Extract faces
                for i in range(len(bboxes)):
                    # Get the number of files in the person's path
                    number_files = len(os.listdir(person_face_path))

                    # Get the location of the face
                    x1, y1, x2, y2, score = bboxes[i]

                    # Extract the face from the image
                    face_image = input_image[y1:y2, x1:x2]

                    # Path to save the face
                    path_save_face = os.path.join(person_face_path, f"{number_files}.jpg")

                    # Save the face to the database
                    cv2.imwrite(path_save_face, face_image)

                    # Extract features from the face
                    images_emb.append(get_feature(face_image=face_image))
                    images_name.append(name_person)

                processed_images += 1

                # Cập nhật progress
                if progress_callback and total_images > 0:
                    percent = 20 + int((processed_images / total_images) * 50)  # 20% -> 70%
                    progress_callback({
                        'step': 3,
                        'total_steps': 5,
                        'message': f'Đang xử lý ảnh {processed_images}/{total_images} - {name_person}',
                        'percent': percent
                    })

    # Check if no new person is found
    if images_emb == [] and images_name == []:
        print("No new person found!")
        return None

    if progress_callback:
        progress_callback({
            'step': 4,
            'total_steps': 5,
            'message': 'Đang lưu features...',
            'percent': 75
        })

    # Convert lists to arrays
    images_emb = np.array(images_emb)
    images_name = np.array(images_name)

    # Read existing features if available
    features = read_features(features_path)

    if features is not None:
        # Unpack existing features
        old_images_name, old_images_emb = features

        # Combine new features with existing features
        images_name = np.hstack((old_images_name, images_name))
        images_emb = np.vstack((old_images_emb, images_emb))

        print("Update features!")

    # Save the combined features
    np.savez_compressed(features_path, images_name=images_name, images_emb=images_emb)

    if progress_callback:
        progress_callback({
            'step': 4,
            'total_steps': 5,
            'message': 'Đang di chuyển dữ liệu vào backup...',
            'percent': 85
        })

    # Move the data of the new person to the backup data directory
    for sub_dir in os.listdir(add_persons_dir):
        dir_to_move = os.path.join(add_persons_dir, sub_dir)
        backup_path = os.path.join(backup_dir, sub_dir)

        # Nếu thư mục đích đã tồn tại trong backup, xóa nó trước
        if os.path.exists(backup_path):
            shutil.rmtree(backup_path)

        # Di chuyển dữ liệu mới vào backup
        shutil.move(dir_to_move, backup_dir, copy_function=shutil.copytree)

    elapsed_time = time.time() - start_time
    success_message = f"Successfully added new person! (Thời gian: {elapsed_time:.2f}s)"
    if specific_student:
        success_message = f"Successfully trained student {specific_student}! (Thời gian: {elapsed_time:.2f}s)"
    print(success_message)

    if progress_callback:
        progress_callback({
            'step': 5,
            'total_steps': 5,
            'message': f'Hoàn thành! Đã xử lý {total_persons} người, {processed_images} ảnh trong {elapsed_time:.1f}s',
            'percent': 100
        })

    return True


if __name__ == "__main__":
    # Parse command line arguments
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--backup-dir",
        type=str,
        default="./datasets/backup",
        help="Directory to save person data.",
    )
    parser.add_argument(
        "--add-persons-dir",
        type=str,
        default="./datasets/new_persons",
        help="Directory to add new persons.",
    )
    parser.add_argument(
        "--faces-save-dir",
        type=str,
        default="./datasets/data/",
        help="Directory to save faces.",
    )
    parser.add_argument(
        "--features-path",
        type=str,
        default="./datasets/face_features/feature",
        help="Path to save face features.",
    )
    parser.add_argument(
        "--reset-cache",
        action="store_true",
        help="Reset feature cache and reprocess backup data",
    )
    opt = parser.parse_args()

    # Run the main function
    add_persons(**vars(opt))
